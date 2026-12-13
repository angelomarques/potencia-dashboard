"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signOut } from "@/lib/auth/client";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { BarChart3, Bot, Clapperboard, HelpCircle, Landmark, LogOut, Palette, Send, Video } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { toast } from "sonner";

interface DashboardHeaderProps {
  user: {
    id: string;
    name: string;
    email: string;
    image?: string | null;
  };
}

export function DashboardHeader({ user }: DashboardHeaderProps) {
  const router = useRouter();

  const handleSignOut = async () => {
    try {
      await signOut();
      toast.success("Signed out successfully");
      router.push("/sign-in");
      router.refresh();
    } catch {
      toast.error("Failed to sign out");
    }
  };

  const initials = user.name
    ? user.name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2)
    : user.email.slice(0, 2).toUpperCase();

  return (
    <header className="sticky top-0 z-30 flex h-16 w-full items-center justify-between border-b border-border/70 bg-background/85 px-6 backdrop-blur-md">
      {/* Brand & App Info */}
      <div className="flex items-center gap-4">
        <Link
          href="/projects"
          className="flex items-center gap-2.5 transition-opacity hover:opacity-90"
        >
          <Logo variant="badge" size={36} className="rounded-lg shadow-sm" />
          <div className="flex flex-col">
            <span className="font-bold text-base tracking-tight leading-tight">
              Potencia
            </span>
            <span className="text-[11px] text-muted-foreground -mt-0.5">
              Dashboard
            </span>
          </div>
        </Link>

        <div className="h-5 w-[1px] bg-border/80" />

        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" asChild className="h-8 gap-1.5 text-xs">
            <Link href="/financas">
              <Landmark className="h-3.5 w-3.5 text-emerald-700" />
              Finance
            </Link>
          </Button>
          <Button variant="ghost" size="sm" asChild className="h-8 gap-1.5 text-xs">
            <Link href="/leads">
              <Send className="h-3.5 w-3.5 text-emerald-500" />
              Leads
            </Link>
          </Button>
          <Button variant="ghost" size="sm" asChild className="h-8 gap-1.5 text-xs">
            <Link href="/content">
              <Clapperboard className="h-3.5 w-3.5 text-violet-500" />
              Content
            </Link>
          </Button>
          <Button variant="ghost" size="sm" asChild className="h-8 gap-1.5 text-xs">
            <Link href="/youtube">
              <Video className="h-3.5 w-3.5 text-red-500" />
              YouTube
            </Link>
          </Button>
          <Button variant="ghost" size="sm" asChild className="h-8 gap-1.5 text-xs">
            <Link href="/analytics">
              <BarChart3 className="h-3.5 w-3.5 text-violet-500" />
              Analytics
            </Link>
          </Button>
          <Button variant="ghost" size="sm" asChild className="h-8 gap-1.5 text-xs">
            <Link href="/help-center">
              <HelpCircle className="h-3.5 w-3.5 text-blue-500" />
              Help center
            </Link>
          </Button>
          <Button variant="ghost" size="sm" asChild className="h-8 gap-1.5 text-xs">
            <Link href="/daisy">
              <Palette className="h-3.5 w-3.5 text-pink-500" />
              Daisy
            </Link>
          </Button>
          <Button variant="ghost" size="sm" asChild className="h-8 gap-1.5 text-xs">
            <Link href="/mcps">
              <Bot className="h-3.5 w-3.5 text-primary" />
              MCPs
            </Link>
          </Button>
        </div>
      </div>

      {/* User & Sign Out Menu */}
      <div className="flex items-center gap-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              className="relative h-9 flex items-center gap-2.5 rounded-full px-2 hover:bg-muted/60"
            >
              <Avatar className="h-8 w-8 border border-border">
                <AvatarFallback className="bg-primary/15 text-primary text-xs font-semibold">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="hidden sm:flex flex-col text-left">
                <span className="text-xs font-medium leading-none text-foreground">
                  {user.name || "Team Member"}
                </span>
                <span className="text-[11px] text-muted-foreground leading-none mt-1 max-w-[140px] truncate">
                  {user.email}
                </span>
              </div>
            </Button>
          </DropdownMenuTrigger>

          <DropdownMenuContent className="w-56" align="end" forceMount>
            <DropdownMenuLabel className="font-normal">
              <div className="flex flex-col space-y-1">
                <p className="text-sm font-medium leading-none">{user.name}</p>
                <p className="text-xs leading-none text-muted-foreground truncate">
                  {user.email}
                </p>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={handleSignOut}
              className="cursor-pointer text-destructive focus:text-destructive"
            >
              <LogOut className="mr-2 h-4 w-4" />
              Sign Out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
