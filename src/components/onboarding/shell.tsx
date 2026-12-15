import Image from "next/image";
import { Icon } from "@/components/inventory/icon";
import type { ReactNode } from "react";

export function OnboardingShell({
  name,
  children,
  guided = false,
}: {
  name: string;
  children: ReactNode;
  guided?: boolean;
}) {
  return (
    <main
      className={
        guided ? "onboarding-shell onboarding-shell-guided" : "onboarding-shell"
      }
    >
      <header className="onboarding-header">
        <Image
          src="/frutalize-logo.svg"
          alt="Frutalize"
          width={130}
          height={53}
          priority
          unoptimized
        />
        <div>
          <h1>Primeiro acesso</h1>
          <p>
            <Icon name="bot" size={16} /> {name}, assistente da Frutalize
          </p>
        </div>
      </header>
      {children}
    </main>
  );
}
