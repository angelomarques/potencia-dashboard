import { createContext, use, useState, type PropsWithChildren } from "react";
import { signInWithEmail, signOutRemote } from "./api";
import { clearPersistedAuth, persistAuth, readStoredAuth } from "./session-store";
import type { AuthState } from "./types";

type SessionContextValue = {
  auth: AuthState;
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: PropsWithChildren) {
  const [auth, setAuth] = useState<AuthState>(readStoredAuth);

  const value: SessionContextValue = {
    auth,
    signIn: async (email, password) => {
      const result = await signInWithEmail(email.trim(), password);
      if (!result.ok) {
        return result.error;
      }
      persistAuth(result.data.user, result.data.cookieHeader);
      setAuth({
        status: "authenticated",
        user: result.data.user,
        cookieHeader: result.data.cookieHeader,
      });
      return null;
    },
    signOut: () => {
      if (auth.status === "authenticated") {
        void signOutRemote(auth.cookieHeader);
      }
      clearPersistedAuth();
      setAuth({ status: "anonymous" });
    },
  };

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const value = use(SessionContext);
  if (!value) {
    throw new Error("useSession must be used inside SessionProvider");
  }
  return value;
}

export function useAuthenticatedSession() {
  const { auth, signOut } = useSession();
  if (auth.status !== "authenticated") {
    throw new Error("Expected an authenticated session");
  }
  return { ...auth, signOut };
}
