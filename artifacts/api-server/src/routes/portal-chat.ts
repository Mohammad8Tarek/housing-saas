import { Router } from "express";
import {
  withTenant,
  portalConversationsTable,
  portalConversationParticipantsTable,
  portalMessagesTable,
  portalMessageReadsTable,
  profilesTable,
} from "@workspace/db";
import { eq, and, desc, asc, inArray, sql, not, or, ilike } from "drizzle-orm";
import { requirePermission } from "../middlewares/permissions.js";
import { requirePortalAuth, portalSession } from "./portal-auth/shared.js";
import {
  broadcastToProperty,
  getOnlineEmployeeIds,
  getAllEmployeeLastSeen,
} from "../lib/websocket.js";
import { getTenantId } from "../lib/request-utils.js";
import { sendPushToProfiles } from "./push-notifications.js";
import { validate } from "../middlewares/validate.js";
import {
  IdParams,
  CommonListQuery,
  CreateConversationBody,
  ChatMessageBody,
  AdminChatMessageBody,
} from "../validation/schemas.js";
import { logger } from "../lib/logger.js";

const router: Router = Router();

// Returns true only if the given profile is a participant of the conversation.
// Used to gate per-conversation writes (send / read-receipt / typing) so a
// resident cannot act on a conversation they are not part of.
async function isParticipant(
  tenantDb: any,
  convId: number,
  profileDbId: number,
): Promise<boolean> {
  const [p] = await tenantDb
    .select({ id: portalConversationParticipantsTable.id })
    .from(portalConversationParticipantsTable)
    .where(
      and(
        eq(portalConversationParticipantsTable.conversationId, convId),
        eq(portalConversationParticipantsTable.profileId, profileDbId),
      ),
    )
    .limit(1);
  return Boolean(p);
}

// ─── PRESENCE ───────────────────────────────────────────────────

// GET /portal-chat/presence — قائمة الموظفين المتصلين الآن وأوقات آخر ظهور
router.get("/presence", async (req, res, next) => {
  try {
    const sess = portalSession(req);
    const adminPropId = (req as any).session?.propertyId;
    const propertyId = sess?.propertyId ?? adminPropId ?? 1;

    const onlineEmployeeIds = getOnlineEmployeeIds(propertyId);
    const lastSeen = getAllEmployeeLastSeen();
    res.json({
      success: true,
      onlineEmployeeIds,
      lastSeen,
    });
  } catch (err) {
    next(err);
  }
});

// ─── CONVERSATIONS ──────────────────────────────────────────────

// GET /portal-chat/conversations — قائمة المحادثات
router.get("/conversations", requirePortalAuth, async (req, res, next) => {
  try {
    const sess = portalSession(req)!;
    const conversations = await withTenant(
      sess.propertyId,
      async (tenantDb) => {
        const participantRows = await tenantDb
          .select({
            conversationId: portalConversationParticipantsTable.conversationId,
          })
          .from(portalConversationParticipantsTable)
          .where(
            eq(portalConversationParticipantsTable.profileId, sess.profileDbId),
          );

        if (participantRows.length === 0) return [];

        const convIds = participantRows.map((r) => r.conversationId);
        const convs = await tenantDb
          .select()
          .from(portalConversationsTable)
          .where(
            and(
              eq(portalConversationsTable.propertyId, sess.propertyId),
              inArray(portalConversationsTable.id, convIds),
            ),
          )
          .orderBy(desc(portalConversationsTable.updatedAt));

        // Get last message + unread count per conversation
        const result = [];
        for (const conv of convs) {
          const [lastMsg] = await tenantDb
            .select()
            .from(portalMessagesTable)
            .where(
              and(
                eq(portalMessagesTable.conversationId, conv.id),
                eq(portalMessagesTable.isDeleted, false),
              ),
            )
            .orderBy(desc(portalMessagesTable.createdAt))
            .limit(1);

          const [unreadResult] = await tenantDb
            .select({ count: sql`COUNT(*)` })
            .from(portalMessagesTable)
            .where(
              and(
                eq(portalMessagesTable.conversationId, conv.id),
                eq(portalMessagesTable.isDeleted, false),
                not(
                  sql`EXISTS (SELECT 1 FROM portal_message_reads WHERE message_id = portal_messages.id AND profile_id = ${sess.profileDbId})`,
                ),
                not(eq(portalMessagesTable.senderId, sess.profileDbId)),
              ),
            );

          // Get participants
          const participants = await tenantDb
            .select({
              profileId: portalConversationParticipantsTable.profileId,
            })
            .from(portalConversationParticipantsTable)
            .where(
              eq(portalConversationParticipantsTable.conversationId, conv.id),
            );

          const participantIds = participants.map((p) => p.profileId);
          let participantsData: any[] = [];
          if (participantIds.length > 0) {
            participantsData = await tenantDb
              .select({
                id: profilesTable.id,
                firstName: profilesTable.firstName,
                lastName: profilesTable.lastName,
                photoUrl: profilesTable.photoUrl,
              })
              .from(profilesTable)
              .where(inArray(profilesTable.id, participantIds));
          }

          let safeLastMsg: any = lastMsg ? { ...lastMsg } : null;
          if (safeLastMsg) {
            if (
              safeLastMsg.contentType !== "image" &&
              (safeLastMsg.content.startsWith("data:image/") ||
                (/^\/9j\/|^iVBORw0KGgo|^R0lGOD|^UklGR/.test(
                  safeLastMsg.content,
                ) &&
                  safeLastMsg.content.length > 50))
            ) {
              safeLastMsg.contentType = "image";
            }
            if (
              (safeLastMsg.contentType === "image" ||
                safeLastMsg.content.startsWith("data:image/")) &&
              safeLastMsg.content.length > 200
            ) {
              safeLastMsg.content = "📷 صورة";
            }
          }

          result.push({
            ...conv,
            lastMessage: safeLastMsg,
            unreadCount: Number(unreadResult?.count || 0),
            participantIds,
            participantsData,
          });
        }
        return result;
      },
    );
    res.json({ success: true, conversations });
  } catch (err) {
    next(err);
  }
});

// POST /portal-chat/conversations — إنشاء محادثة جديدة
router.post(
  "/conversations",
  requirePortalAuth,
  validate({ body: CreateConversationBody }),
  async (req, res, next): Promise<any> => {
    try {
      const sess = portalSession(req)!;
      const { participantIds, subject } = req.body;
      if (
        !participantIds ||
        !Array.isArray(participantIds) ||
        participantIds.length === 0
      ) {
        return res.status(400).json({
          success: false,
          message: "قائمة المشاركين مطلوبة",
          messageEn: "participantIds required",
        });
      }

      const allParticipantIds = [
        ...new Set([sess.profileDbId, ...participantIds]),
      ];
      const isGroup = allParticipantIds.length > 2;

      const [conversation] = await withTenant(
        sess.propertyId,
        async (tenantDb) => {
          return await tenantDb
            .insert(portalConversationsTable)
            .values({
              propertyId: sess.propertyId,
              subject: subject || null,
              isGroup,
              createdBy: sess.profileDbId,
            })
            .returning();
        },
      );

      await withTenant(sess.propertyId, async (tenantDb) => {
        await tenantDb.insert(portalConversationParticipantsTable).values(
          allParticipantIds.map((empId) => ({
            conversationId: conversation.id,
            profileId: empId,
          })),
        );
      });

      res.json({ success: true, conversation });
    } catch (err) {
      next(err);
    }
  },
);

// ─── Typing State Tracking (In-Memory) ──────────────────────────
const typingState = new Map<number, Set<number>>(); // convId -> Set of profileIds

function setTyping(convId: number, profileId: number) {
  if (!typingState.has(convId)) {
    typingState.set(convId, new Set());
  }
  typingState.get(convId)!.add(profileId);
  // Clear after 3 seconds
  setTimeout(() => {
    const s = typingState.get(convId);
    if (s) {
      s.delete(profileId);
      if (s.size === 0) typingState.delete(convId);
    }
  }, 3000);
}

// ─── MESSAGES ───────────────────────────────────────────────────

// GET /portal-chat/conversations/:id/messages — رسائل المحادثة
router.get(
  "/conversations/:id/messages",
  requirePortalAuth,
  validate({ params: IdParams }),
  async (req, res, next) => {
    try {
      const sess = portalSession(req)!;
      const convId = Number(req.params.id);

      await withTenant(sess.propertyId, async (tenantDb) => {
        // Check participant access
        const [participant] = await tenantDb
          .select()
          .from(portalConversationParticipantsTable)
          .where(
            and(
              eq(portalConversationParticipantsTable.conversationId, convId),
              eq(
                portalConversationParticipantsTable.profileId,
                sess.profileDbId,
              ),
            ),
          )
          .limit(1);

        if (!participant) {
          res.status(403).json({
            success: false,
            message: "لا تملك صلاحية الوصول إلى هذه المحادثة",
            messageEn: "Not a participant",
          });
          return;
        }

        // Fetch messages
        const messages = await tenantDb
          .select()
          .from(portalMessagesTable)
          .where(
            and(
              eq(portalMessagesTable.conversationId, convId),
              eq(portalMessagesTable.isDeleted, false),
            ),
          )
          .orderBy(asc(portalMessagesTable.createdAt));

        // Fetch reads for all messages
        const reads = await tenantDb
          .select()
          .from(portalMessageReadsTable)
          .where(
            inArray(
              portalMessageReadsTable.messageId,
              messages.map((m) => m.id),
            ),
          );

        const msgMap = new Map(
          messages.map((m) => [m.id, { ...m, reads: [] as any[] }]),
        );
        reads.forEach((r) => {
          if (msgMap.has(r.messageId)) {
            msgMap.get(r.messageId)!.reads.push(r);
          }
        });

        // Get senders
        const senderIds = [...new Set(messages.map((m) => m.senderId))];
        let senders: any[] = [];
        if (senderIds.length > 0) {
          senders = await tenantDb
            .select({
              id: profilesTable.id,
              firstName: profilesTable.firstName,
              lastName: profilesTable.lastName,
              photoUrl: profilesTable.photoUrl,
              department: profilesTable.department,
              jobTitle: profilesTable.jobTitle,
            })
            .from(profilesTable)
            .where(inArray(profilesTable.id, senderIds));
        }

        const sendersDict = senders.reduce((acc, emp) => {
          acc[emp.id] = emp;
          return acc;
        }, {});

        const typingUsers = Array.from(typingState.get(convId) || []).filter(
          (id) => id !== sess.profileDbId,
        );

        res.json({
          success: true,
          messages: Array.from(msgMap.values()),
          senders: sendersDict,
          typingUsers,
        });
      });
    } catch (err) {
      next(err);
    }
  },
);

// POST /portal-chat/conversations/:id/messages — إرسال رسالة
router.post(
  "/conversations/:id/messages",
  requirePortalAuth,
  validate({ params: IdParams }),
  validate({ body: ChatMessageBody }),
  async (req, res, next) => {
    try {
      const sess = portalSession(req)!;
      const convId = Number(req.params.id);
      const { content, contentType } = req.body;
      if (!content || !content.trim()) {
        return res.status(400).json({
          success: false,
          message: "لا يمكن إرسال رسالة فارغة",
          messageEn: "Content required",
        });
      }

      // Object-level authz: only a participant may post into the conversation.
      const allowed = await withTenant(sess.propertyId, (tenantDb) =>
        isParticipant(tenantDb, convId, sess.profileDbId),
      );
      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "لا تملك صلاحية الوصول إلى هذه المحادثة",
          messageEn: "Not a participant",
        });
      }

      const [message] = await withTenant(sess.propertyId, async (tenantDb) => {
        // Update conversation updatedAt
        await tenantDb
          .update(portalConversationsTable)
          .set({ updatedAt: new Date() })
          .where(eq(portalConversationsTable.id, convId));
        // Insert message
        const trimmedContent = content.trim();
        const detectedType =
          contentType === "image" ||
          trimmedContent.startsWith("data:image/") ||
          (/^\/9j\/|^iVBORw0KGgo|^R0lGOD|^UklGR/.test(trimmedContent) &&
            trimmedContent.length > 50)
            ? "image"
            : contentType === "audio" || trimmedContent.startsWith("[AUDIO]:")
              ? "audio"
              : contentType === "file" || trimmedContent.startsWith("[FILE]:")
                ? "file"
                : contentType === "location" ||
                    trimmedContent.startsWith("[LOCATION]:")
                  ? "location"
                  : contentType === "call" ||
                      trimmedContent.startsWith("[CALL]:")
                    ? "call"
                    : "text";

        return await tenantDb
          .insert(portalMessagesTable)
          .values({
            conversationId: convId,
            senderId: sess.profileDbId,
            content: trimmedContent,
            contentType: detectedType,
          })
          .returning();
      });

      // Broadcast via WebSocket using the standard data_updated event type
      await broadcastToProperty(sess.propertyId, {
        module: "chat",
        action: "new_message",
        data: { conversationId: convId, message },
      });

      // Send background push notification to other participants (wakes up phone if screen off)
      withTenant(sess.propertyId, async (tenantDb) => {
        const otherParticipants = await tenantDb
          .select({ profileId: portalConversationParticipantsTable.profileId })
          .from(portalConversationParticipantsTable)
          .where(
            and(
              eq(portalConversationParticipantsTable.conversationId, convId),
              not(
                eq(
                  portalConversationParticipantsTable.profileId,
                  sess.profileDbId,
                ),
              ),
            ),
          );
        const recipientIds = otherParticipants.map((p) => p.profileId);
        if (recipientIds.length > 0) {
          const preview =
            message.contentType === "image"
              ? "📷 أرسل صورة"
              : message.contentType === "audio"
                ? "🎵 رسالة صوتية"
                : message.contentType === "file"
                  ? "📎 ملف مرفق"
                  : message.content.slice(0, 80);

          await sendPushToProfiles(sess.propertyId, recipientIds, {
            title: sess.fullName || "رسالة جديدة",
            titleAr: sess.fullName || "رسالة جديدة",
            body: preview,
            bodyAr: preview,
            tag: `chat-conv-${convId}`,
            url: "/dashboard",
          });
        }
      }).catch((err) => logger.error({ err }, "[portal-chat] Push error"));

      return res.json({ success: true, message });
    } catch (err) {
      return next(err);
    }
  },
);

// PUT /portal-chat/conversations/:id/read — تحديث آخر قراءة
router.put(
  "/conversations/:id/read",
  requirePortalAuth,
  validate({ params: IdParams }),
  async (req, res, next) => {
    try {
      const sess = portalSession(req)!;
      const convId = Number(req.params.id);

      // Object-level authz: only a participant may mark the conversation read.
      const allowed = await withTenant(sess.propertyId, (tenantDb) =>
        isParticipant(tenantDb, convId, sess.profileDbId),
      );
      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "لا تملك صلاحية الوصول إلى هذه المحادثة",
          messageEn: "Not a participant",
        });
      }

      await withTenant(sess.propertyId, async (tenantDb) => {
        // Update lastReadAt on participant
        await tenantDb
          .update(portalConversationParticipantsTable)
          .set({ lastReadAt: new Date() })
          .where(
            and(
              eq(portalConversationParticipantsTable.conversationId, convId),
              eq(
                portalConversationParticipantsTable.profileId,
                sess.profileDbId,
              ),
            ),
          );

        // Mark all messages as read
        const unreadMessages = await tenantDb
          .select({ id: portalMessagesTable.id })
          .from(portalMessagesTable)
          .where(
            and(
              eq(portalMessagesTable.conversationId, convId),
              eq(portalMessagesTable.isDeleted, false),
              not(eq(portalMessagesTable.senderId, sess.profileDbId)),
              not(
                sql`EXISTS (SELECT 1 FROM portal_message_reads WHERE message_id = portal_messages.id AND profile_id = ${sess.profileDbId})`,
              ),
            ),
          );

        if (unreadMessages.length > 0) {
          await tenantDb.insert(portalMessageReadsTable).values(
            unreadMessages.map((m) => ({
              messageId: m.id,
              profileId: sess.profileDbId,
            })),
          );
        }
      });

      // Broadcast the read receipt so the sender's UI updates instantly
      await broadcastToProperty(sess.propertyId, {
        module: "chat",
        action: "read_receipt",
        data: { conversationId: convId, readerId: sess.profileDbId },
      });

      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  },
);

// POST /portal-chat/conversations/:id/typing — مؤشر الكتابة
router.post(
  "/conversations/:id/typing",
  requirePortalAuth,
  validate({ params: IdParams }),
  async (req, res, next) => {
    try {
      const sess = portalSession(req)!;
      const convId = Number(req.params.id);

      // Object-level authz: only a participant may emit typing indicators.
      const allowed = await withTenant(sess.propertyId, (tenantDb) =>
        isParticipant(tenantDb, convId, sess.profileDbId),
      );
      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "لا تملك صلاحية الوصول إلى هذه المحادثة",
          messageEn: "Not a participant",
        });
      }

      setTyping(convId, sess.profileDbId);

      await broadcastToProperty(sess.propertyId, {
        module: "chat",
        action: "typing_start",
        data: {
          conversationId: convId,
          profileId: sess.profileDbId,
          employeeId: sess.profileDbId,
        },
      });

      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  },
);

// ─── ADMIN: Moderation ──────────────────────────────────────────

// GET /portal-chat/admin/conversations — قائمة المحادثات (أدمن)
router.get(
  "/admin/conversations",
  requirePermission("portal_content", "view"),
  async (req, res, next): Promise<any> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId)
        return res.status(400).json({
          success: false,
          message: "معرّف الفندق مطلوب",
          messageEn: "propertyId required",
        });
      const conversations = await withTenant(propertyId, async (tenantDb) => {
        return await tenantDb
          .select()
          .from(portalConversationsTable)
          .where(eq(portalConversationsTable.propertyId, propertyId))
          .orderBy(desc(portalConversationsTable.updatedAt));
      });
      res.json({ success: true, conversations });
    } catch (err) {
      next(err);
    }
  },
);

// GET /portal-chat/admin/conversations/:id/messages — رسائل محادثة (أدمن)
router.get(
  "/admin/conversations/:id/messages",
  requirePermission("portal_content", "view"),
  validate({ params: IdParams }),
  async (req, res, next) => {
    try {
      const propertyId = getTenantId(req);
      const convId = Number(req.params.id);

      await withTenant(propertyId, async (tenantDb) => {
        // Fetch messages
        const messages = await tenantDb
          .select()
          .from(portalMessagesTable)
          .where(
            and(
              eq(portalMessagesTable.conversationId, convId),
              eq(portalMessagesTable.isDeleted, false),
            ),
          )
          .orderBy(asc(portalMessagesTable.createdAt));

        // Get senders
        const senderIds = [...new Set(messages.map((m) => m.senderId))];
        let senders: any[] = [];
        if (senderIds.length > 0) {
          senders = await tenantDb
            .select({
              id: profilesTable.id,
              firstName: profilesTable.firstName,
              lastName: profilesTable.lastName,
              photoUrl: profilesTable.photoUrl,
              department: profilesTable.department,
              jobTitle: profilesTable.jobTitle,
            })
            .from(profilesTable)
            .where(inArray(profilesTable.id, senderIds));
        }

        const sendersDict = senders.reduce((acc, emp) => {
          acc[emp.id] = emp;
          return acc;
        }, {});

        res.json({
          success: true,
          messages,
          senders: sendersDict,
        });
      });
    } catch (err) {
      next(err);
    }
  },
);

// POST /portal-chat/admin/conversations/:id/messages — إرسال رسالة كأدمن
router.post(
  "/admin/conversations/:id/messages",
  requirePermission("portal_content", "create"),
  validate({ params: IdParams }),
  validate({ body: AdminChatMessageBody }),
  async (req, res, next) => {
    try {
      const propertyId = getTenantId(req);
      const convId = Number(req.params.id);
      const { content } = req.body;

      if (!content || !content.trim()) {
        res.status(400).json({
          success: false,
          message: "لا يمكن إرسال رسالة فارغة",
          messageEn: "Content required",
        });
        return;
      }

      const [message] = await withTenant(propertyId, async (tenantDb) => {
        // Update conversation updatedAt
        await tenantDb
          .update(portalConversationsTable)
          .set({ updatedAt: new Date() })
          .where(eq(portalConversationsTable.id, convId));

        return await tenantDb
          .insert(portalMessagesTable)
          .values({
            conversationId: convId,
            senderId: 0, // 0 indicates Admin/System
            content: content.trim(),
            contentType: "text",
          })
          .returning();
      });

      await broadcastToProperty(propertyId, {
        module: "chat",
        action: "new_message",
        data: { conversationId: convId, message },
      });

      res.json({ success: true, message });
    } catch (err) {
      next(err);
    }
  },
);

// DELETE /portal-chat/admin/messages/:id — حذف رسالة (moderation)
router.delete(
  "/admin/messages/:id",
  requirePermission("portal_content", "delete"),
  validate({ params: IdParams }),
  async (req, res, next) => {
    try {
      const propertyId = getTenantId(req);
      const id = Number(req.params.id);
      await withTenant(propertyId, async (tenantDb) => {
        await tenantDb
          .update(portalMessagesTable)
          .set({ isDeleted: true, deletedAt: new Date() })
          .where(eq(portalMessagesTable.id, id));
      });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// GET /portal-chat/admin/stats — إحصائيات
router.get(
  "/admin/stats",
  requirePermission("portal_content", "view"),
  async (req, res, next): Promise<any> => {
    try {
      const propertyId = getTenantId(req);
      if (!propertyId)
        return res.status(400).json({
          success: false,
          message: "معرّف الفندق مطلوب",
          messageEn: "propertyId required",
        });
      const stats = await withTenant(propertyId, async (tenantDb) => {
        const [convCount] = await tenantDb
          .select({ count: sql`COUNT(*)` })
          .from(portalConversationsTable)
          .where(eq(portalConversationsTable.propertyId, propertyId));
        const [msgCount] = await tenantDb
          .select({ count: sql`COUNT(*)` })
          .from(portalMessagesTable);
        return {
          conversations: Number(convCount?.count || 0),
          totalMessages: Number(msgCount?.count || 0),
        };
      });
      res.json({ success: true, ...stats });
    } catch (err) {
      next(err);
    }
  },
);

// GET /portal-chat/employees — بحث زملاء العمل للشات
router.get(
  "/employees",
  requirePortalAuth,
  validate({ query: CommonListQuery }),
  async (req, res, next) => {
    try {
      const sess = portalSession(req)!;
      const search = ((req.query.search as string) || "").trim();

      const employees = await withTenant(sess.propertyId, async (tenantDb) => {
        const baseSelect = tenantDb
          .select({
            id: profilesTable.id,
            firstName: profilesTable.firstName,
            lastName: profilesTable.lastName,
            department: profilesTable.department,
            jobTitle: profilesTable.jobTitle,
            photoUrl: profilesTable.photoUrl,
            profileId: profilesTable.profileId,
            status: profilesTable.status,
          })
          .from(profilesTable);

        const excludeSelfAndLeft = and(
          not(eq(profilesTable.id, sess.profileDbId)),
          not(
            sql`UPPER(${profilesTable.status}) IN ('LEFT', 'TERMINATED', 'DEPARTED')`,
          ),
        );

        if (search) {
          const term = `%${search}%`;
          return await baseSelect
            .where(
              and(
                excludeSelfAndLeft,
                or(
                  ilike(profilesTable.firstName, term),
                  ilike(profilesTable.lastName, term),
                  ilike(profilesTable.profileId, term),
                  ilike(profilesTable.nationalId, term),
                  ilike(profilesTable.department, term),
                  ilike(profilesTable.jobTitle, term),
                  sql`CONCAT(${profilesTable.firstName}, ' ', ${profilesTable.lastName}) ILIKE ${term}`,
                  sql`CONCAT(${profilesTable.firstName}, ' ', ${profilesTable.thirdName}, ' ', ${profilesTable.lastName}) ILIKE ${term}`,
                ),
              ),
            )
            .limit(50);
        }

        return await baseSelect.where(excludeSelfAndLeft).limit(50);
      });

      res.json({ success: true, employees });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
