import { Text } from "react-native";
import { Button, Card, Heading, Screen, Subcopy } from "../../../components/ui";
import { API_BASE_URL } from "../../../lib/api";
import { useAuthenticatedSession } from "../../../lib/session-context";

export default function AccountScreen() {
  const { user, signOut } = useAuthenticatedSession();

  return (
    <Screen>
      <Heading>Account</Heading>
      <Card>
        <Text style={{ fontSize: 18, fontWeight: "700" }}>{user.name}</Text>
        <Subcopy>{user.email}</Subcopy>
        <Subcopy>API {API_BASE_URL}</Subcopy>
      </Card>
      <Button label="Sign out" variant="danger" onPress={signOut} />
    </Screen>
  );
}
