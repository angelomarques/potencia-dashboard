import { useState } from "react";
import { Image, KeyboardAvoidingView, Platform, ScrollView } from "react-native";
import { Button, ErrorBanner, Field, Heading, Screen, Subcopy } from "../components/ui";
import { API_BASE_URL } from "../lib/api";
import { useSession } from "../lib/session-context";

export default function SignInScreen() {
  const { signIn } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Screen>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 16, paddingTop: 48 }}
        >
          <Image
            source={require("../../assets/logo.png")}
            style={{ width: 56, height: 56, borderRadius: 12 }}
          />
          <Heading>Potencia</Heading>
          <Subcopy>
            Sign in with your dashboard account. This app talks to{" "}
            {API_BASE_URL} and does not ship its own backend.
          </Subcopy>
          <ErrorBanner message={error} />
          <Field
            label="Email"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
          />
          <Field
            label="Password"
            secureTextEntry
            autoComplete="password"
            value={password}
            onChangeText={setPassword}
          />
          <Button
            label="Sign in"
            loading={loading}
            disabled={!email || !password}
            onPress={() => {
              setLoading(true);
              setError(null);
              void signIn(email, password).then((message) => {
                setLoading(false);
                if (message) {
                  setError(message);
                }
              });
            }}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
