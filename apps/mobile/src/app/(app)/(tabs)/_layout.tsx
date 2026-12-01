import { Tabs } from "expo-router";
import { Text } from "react-native";
import { colors } from "../../../lib/theme";

function TabLabel({
  title,
  focused,
}: {
  title: string;
  focused: boolean;
}) {
  return (
    <Text
      style={{
        fontSize: 11,
        fontWeight: "700",
        color: focused ? colors.primary : colors.muted,
      }}
    >
      {title}
    </Text>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShadowVisible: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: "#fff" },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Projects",
          tabBarLabel: ({ focused }) => (
            <TabLabel title="Projects" focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="financas"
        options={{
          title: "Finanças",
          tabBarLabel: ({ focused }) => (
            <TabLabel title="Finanças" focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="youtube"
        options={{
          title: "YouTube",
          tabBarLabel: ({ focused }) => (
            <TabLabel title="YouTube" focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: "Account",
          tabBarLabel: ({ focused }) => (
            <TabLabel title="Account" focused={focused} />
          ),
        }}
      />
    </Tabs>
  );
}
