import { useState } from "react";
import { useLanguage } from "@/context/LanguageContext";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import PortalAnalyticsDashboard from "@/components/PortalAnalyticsDashboard";

import PortalReports from "@/components/PortalReports";
import PortalCategoriesAndTags from "@/components/PortalCategoriesAndTags";
import PortalFoodTransport from "@/components/PortalFoodTransport";
import PortalChat from "@/components/PortalChat";
import {
  Star,
  Trophy,
  MessageSquare,
  Globe,
  BarChart3,
  Users,
  Palette,
  UtensilsCrossed,
  MessageCircle,
  Megaphone,
} from "lucide-react";

import { PortalContactsSection } from "./components/PortalContactsSection";
import { EvaluationsSection } from "./components/EvaluationsSection";
import { ActivitiesSection } from "./components/ActivitiesSection";
import { PortalAccountsSection } from "./components/PortalAccountsSection";
import { PortalDocsSection } from "./components/PortalDocsSection";
import { AnnouncementsSection } from "./components/AnnouncementsSection";
export function PortalPage() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const [activeTab, setActiveTab] = useState("analytics");
  const [reportType, setReportType] = useState<string | undefined>(undefined);

  // Called from ActivitiesSection to jump to Reports tab pre-set to activities
  const handleViewActivityReport = () => {
    setReportType("activities");
    setActiveTab("reports");
    setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 100);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">
          {ar ? "إدارة محتوى بوابة المقيمين" : "Resident Portal Management"}
        </h1>
        <p className="text-xs text-muted-foreground mt-1">
          {ar
            ? "لوحة الإدارة والتحكم لمحتوى، حسابات، فعاليات، ومستندات بوابة السكان"
            : "Administrative dashboard for managing resident portal content, accounts, and events"}
        </p>
      </div>
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="w-full md:w-auto flex gap-2 whitespace-nowrap mb-8 overflow-x-auto pb-2 scrollbar-hide scroll-smooth">
          <TabsTrigger
            value="analytics"
            className="inline-flex items-center gap-2 text-xs lg:text-sm whitespace-nowrap"
          >
            <BarChart3 className="w-4 h-4" /> {ar ? "التحليلات" : "Analytics"}
          </TabsTrigger>
          <TabsTrigger
            value="accounts"
            className="inline-flex items-center gap-2 text-xs lg:text-sm whitespace-nowrap"
          >
            <Users className="w-4 h-4" /> {ar ? "الحسابات" : "Accounts"}
          </TabsTrigger>
          <TabsTrigger
            value="evaluations"
            className="inline-flex items-center gap-2 text-xs lg:text-sm whitespace-nowrap"
          >
            <Star className="w-4 h-4" /> {ar ? "التقييمات" : "Evaluations"}
          </TabsTrigger>
          <TabsTrigger
            value="activities"
            className="inline-flex items-center gap-2 text-xs lg:text-sm whitespace-nowrap"
          >
            <Trophy className="w-4 h-4" /> {ar ? "الفعاليات" : "Activities"}
          </TabsTrigger>
          <TabsTrigger
            value="contacts"
            className="inline-flex items-center gap-2 text-xs lg:text-sm whitespace-nowrap"
          >
            <Globe className="w-4 h-4" /> {ar ? "جهات الاتصال" : "Contacts"}
          </TabsTrigger>
          <TabsTrigger
            value="documents"
            className="inline-flex items-center gap-2 text-xs lg:text-sm whitespace-nowrap"
          >
            <MessageSquare className="w-4 h-4" />{" "}
            {ar ? "المستندات" : "Documents"}
          </TabsTrigger>

          <TabsTrigger
            value="reports"
            className="inline-flex items-center gap-2 text-xs lg:text-sm whitespace-nowrap"
          >
            <BarChart3 className="w-4 h-4" /> {ar ? "التقارير" : "Reports"}
          </TabsTrigger>
          <TabsTrigger
            value="categories"
            className="inline-flex items-center gap-2 text-xs lg:text-sm whitespace-nowrap"
          >
            <Palette className="w-4 h-4" /> {ar ? "التصنيفات" : "Categories"}
          </TabsTrigger>
          <TabsTrigger
            value="food"
            className="inline-flex items-center gap-2 text-xs lg:text-sm whitespace-nowrap"
          >
            <UtensilsCrossed className="w-4 h-4" /> {ar ? "الطعام" : "Food"}
          </TabsTrigger>
          <TabsTrigger
            value="chat"
            className="inline-flex items-center gap-2 text-xs lg:text-sm whitespace-nowrap"
          >
            <MessageCircle className="w-4 h-4" /> {ar ? "المحادثات" : "Chat"}
          </TabsTrigger>
          <TabsTrigger
            value="announcements"
            className="inline-flex items-center gap-2 text-xs lg:text-sm whitespace-nowrap"
          >
            <Megaphone className="w-4 h-4" />{" "}
            {ar ? "الإعلانات" : "Announcements"}
          </TabsTrigger>
        </TabsList>

        <TabsContent
          value="analytics"
          className="animate-in fade-in slide-in-from-bottom-2 duration-300"
        >
          <PortalAnalyticsDashboard
            onViewReports={() => {
              setReportType(undefined);
              setActiveTab("reports");
            }}
          />
        </TabsContent>

        <TabsContent
          value="accounts"
          className="animate-in fade-in slide-in-from-bottom-2 duration-300"
        >
          <Card>
            <CardContent className="pt-6">
              <PortalAccountsSection />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent
          value="evaluations"
          className="animate-in fade-in slide-in-from-bottom-2 duration-300"
        >
          <Card>
            <CardContent className="pt-6">
              <EvaluationsSection
                onViewReport={() => {
                  setReportType("evaluations");
                  setActiveTab("reports");
                }}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent
          value="activities"
          className="animate-in fade-in slide-in-from-bottom-2 duration-300"
        >
          <ActivitiesSection onViewReport={handleViewActivityReport} />
        </TabsContent>

        <TabsContent
          value="contacts"
          className="animate-in fade-in slide-in-from-bottom-2 duration-300"
        >
          <Card>
            <CardContent className="pt-6">
              <PortalContactsSection />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent
          value="documents"
          className="animate-in fade-in slide-in-from-bottom-2 duration-300"
        >
          <Card>
            <CardContent className="pt-6">
              <PortalDocsSection />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent
          value="reports"
          className="animate-in fade-in slide-in-from-bottom-2 duration-300"
        >
          <PortalReports defaultType={reportType} key={reportType} />
        </TabsContent>

        <TabsContent
          value="categories"
          className="animate-in fade-in slide-in-from-bottom-2 duration-300"
        >
          <Card>
            <CardContent className="pt-6">
              <PortalCategoriesAndTags />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent
          value="food"
          className="animate-in fade-in slide-in-from-bottom-2 duration-300"
        >
          <Card>
            <CardContent className="pt-6">
              <PortalFoodTransport />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent
          value="chat"
          className="animate-in fade-in slide-in-from-bottom-2 duration-300"
        >
          <Card>
            <CardContent className="pt-6">
              <PortalChat />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent
          value="announcements"
          className="animate-in fade-in slide-in-from-bottom-2 duration-300"
        >
          <Card>
            <CardContent className="pt-6">
              <AnnouncementsSection />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
