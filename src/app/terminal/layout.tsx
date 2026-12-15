import { StaffPresence } from "@/components/staff-presence";

export default function TerminalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div data-terminal-page>
      <StaffPresence />
      {children}
    </div>
  );
}
