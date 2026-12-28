const paths = {
  moon: ["M20.9 13.35A9 9 0 0 1 10.65 3.1a9 9 0 1 0 10.25 10.25Z"],
  sun: [
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
    "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19m0-14-1.4 1.4M6.4 17.6 5 19",
  ],
  bug: [
    "M8 7V6a4 4 0 0 1 8 0v1",
    "M9 3 7 1M15 3l2-2",
    "M12 7v14",
    "M7 7h10v9a5 5 0 0 1-10 0z",
    "M7 10 3 8V5M17 10l4-2V5M7 13H2m15 0h5M7 16l-4 2v3m14-5 4 2v3",
  ],
  overview: ["M3 3h7v7H3z", "M14 3h7v7h-7z", "M3 14h7v7H3z", "M14 14h7v7h-7z"],
  inventory: [
    "M3 7l9-4 9 4-9 4z",
    "M3 7v10l9 4 9-4V7",
    "M12 11v10",
    "M7 5l10 4",
  ],
  movements: ["M3 7h17l-4-4", "M21 17H4l4 4", "M20 7l-4 4", "M4 17l4-4"],
  product: [
    "M20 13l-7 7a2 2 0 0 1-3 0l-7-7V3h10l7 7a2 2 0 0 1 0 3z",
    "M7 7h.01",
  ],
  variant: ["M4 8h16v13H4z", "M3 4h18v4H3z", "M9 12h6"],
  supplier: [
    "M3 6h12v12H3z",
    "M15 10h4l3 4v4h-7",
    "M5 18a2 2 0 1 0 4 0",
    "M16 18a2 2 0 1 0 4 0",
  ],
  customer: [
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2",
    "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
    "M22 21v-2a4 4 0 0 0-3-3.87",
    "M16 3.13a4 4 0 0 1 0 7.75",
  ],
  location: [
    "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0z",
    "M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
  ],
  category: [
    "M8 5h13",
    "M8 12h13",
    "M8 19h13",
    "M3 5h.01",
    "M3 12h.01",
    "M3 19h.01",
  ],
  history: ["M3 11a9 9 0 1 1 3 8", "M3 3v8h8", "M12 7v5l3 2"],
  receive: ["M4 9h16v11H4z", "M8 4h8", "M12 3v11", "M9 11l3 3 3-3"],
  dispatch: ["M4 9h16v11H4z", "M8 4h8", "M12 14V3", "M9 6l3-3 3 3"],
  kanban: ["M5 3v14", "M12 3v8", "M19 3v18"],
  finance: ["M3 6h18v13H3z", "M3 10h18", "M7 15h4"],
  wallet: [
    "M3 7h18v12H3z",
    "M3 7l3-3h12l3 3",
    "M16 13h5v3h-5a1.5 1.5 0 0 1 0-3z",
  ],
  sale: ["M5 8h14l-1 13H6z", "M8 10V7a4 4 0 0 1 8 0v3"],
  users: [
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2",
    "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
    "M22 21v-2a4 4 0 0 0-3-3.87",
    "M16 3.13a4 4 0 0 1 0 7.75",
  ],
  home: ["M3 11 12 3l9 8", "M5 10v10h5v-6h4v6h5V10"],
  bot: [
    "M12 3v3",
    "M5 8h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z",
    "M9 13h.01M15 13h.01",
    "M9 16.2c1.8 1 4.2 1 6 0",
  ],
  paperclip: [
    "M21 11.5 12.5 20a5 5 0 0 1-7-7l9-9a3.3 3.3 0 0 1 4.7 4.7l-9 9a1.7 1.7 0 0 1-2.4-2.4l8.3-8.3",
  ],
  mic: [
    "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z",
    "M5 11a7 7 0 0 0 14 0",
    "M12 18v3",
  ],
  send: ["M22 2 11 13", "M22 2l-7 20-4-9-9-4z"],
  arrowUp: ["M12 20V4", "m5 11 7-7 7 7"],
  stop: ["M6 6h12v12H6z"],
  file: [
    "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z",
    "M14 3v5h5",
  ],
  lock: [
    "M7 10V7a5 5 0 0 1 10 0v3",
    "M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z",
    "M12 14v3",
  ],
  close: ["M6 6l12 12", "M18 6 6 18"],
  eye: [
    "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z",
    "M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  ],
  eyeOff: [
    "M3 3l18 18",
    "M10.6 6.1C11 6 11.5 6 12 6c6.5 0 10 6 10 6a15 15 0 0 1-3 3.3",
    "M6.2 7.8A17 17 0 0 0 2 12s3.5 6 10 6c1.5 0 2.9-.3 4.1-.9",
  ],
  catalog: ["M4 4h6v6H4z", "M14 4h6v6h-6z", "M4 14h6v6H4z", "M14 14h6v6h-6z"],
  camera: [
    "M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z",
    "M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  ],
  support: [
    "M12 3a7 7 0 0 0-7 7v2",
    "M19 12v-2a7 7 0 0 0-7-7",
    "M5 12v3a2 2 0 0 0 2 2h1v-7H7a2 2 0 0 0-2 2z",
    "M19 12v3a2 2 0 0 1-2 2h-1v-7h1a2 2 0 0 1 2 2z",
    "M12 19v2",
    "M8 21h8",
  ],
  filter: ["M4 5h16l-6.2 7.2V19l-3.6 2v-8.8z"],
  clock: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3 2"],
} as const;
export type IconName = keyof typeof paths;
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name].map((path, index) => (
        <path key={index} d={path} />
      ))}
    </svg>
  );
}
