import { useState } from "react";
import { Text } from "react-native";
import { Button, Card, Heading, Screen, Subcopy } from "../../../components/ui";
import { API_BASE_URL, sendTestPush } from "../../../lib/api";
import { useAuthenticatedSession } from "../../../lib/session-context";

export default function AccountScreen() {
  const { user, cookieHeader, signOut } = useAuthenticatedSession();
  const [testMessage, setTestMessage] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  return (
    <Screen>
      <Heading>Account</Heading>
      <Card>
        <Text style={{ fontSize: 18, fontWeight: "700" }}>{user.name}</Text>
        <Subcopy>{user.email}</Subcopy>
        <Subcopy>API {API_BASE_URL}</Subcopy>
      </Card>
      {testMessage ? <Subcopy>{testMessage}</Subcopy> : null}
      <Button
        label="Send test notification"
        loading={testing}
        onPress={() => {
          setTesting(true);
          void sendTestPush(cookieHeader).then((result) => {
            setTesting(false);
            if (!result.ok) {
              setTestMessage(result.error);
              return;
            }
            if (result.data.sent === 0) {
              setTestMessage(
                "No Android Expo token yet. Use a development build, not Expo Go.",
              );
              return;
            }
            setTestMessage(`Sent ${result.data.sent} test notification(s).`);
          });
        }}
      />
      <Button label="Sign out" variant="danger" onPress={signOut} />
    </Screen>
  );
}
