import { StaffPresence } from "@/components/staff-presence";
import { ReportDialogProvider } from "@/components/support/report-dialog";

export default function TerminalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ReportDialogProvider>
      <div data-terminal-page>
        <StaffPresence />
        {children}
      </div>
    </ReportDialogProvider>
  );
}
