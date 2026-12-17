"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useNotificationsState } from "./notifications-context";

export function NotificationBell() {
  const { unread } = useNotificationsState();
  const count = unread ?? 0;
  const label = count > 0 ? `Notifications, ${count} non lue(s)` : "Notifications";
  return (
    <Link
      href="/notifications"
      aria-label={label}
      className="relative inline-flex size-9 items-center justify-center rounded-lg border bg-background hover:bg-muted"
    >
      <Bell aria-hidden="true" className="size-4" />
      {count > 0 && (
        <span
          data-testid="notification-badge"
          className="absolute -right-1.5 -top-1.5 flex min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-medium leading-5 text-white"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
