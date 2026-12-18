import Ionicons from "@expo/vector-icons/Ionicons";
import { Tabs } from "expo-router";
import type { ComponentProps } from "react";
import { Text, type ColorValue } from "react-native";
import { colors } from "../../../lib/theme";

type IoniconName = ComponentProps<typeof Ionicons>["name"];

function TabIcon({
  name,
  color,
  size,
  focused,
}: {
  name: IoniconName;
  color: ColorValue;
  size: number;
  focused: boolean;
}) {
  return (
    <Ionicons
      name={name}
      size={size}
      color={
        typeof color === "string"
          ? color
          : focused
            ? colors.primary
            : colors.muted
      }
    />
  );
}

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
          tabBarIcon: ({ focused, color, size }) => (
            <TabIcon
              name={focused ? "folder" : "folder-outline"}
              size={size}
              color={color}
              focused={focused}
            />
          ),
          tabBarLabel: ({ focused }) => (
            <TabLabel title="Projects" focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="studio"
        options={{
          title: "Studio",
          headerShown: false,
          tabBarIcon: ({ focused, color, size }) => (
            <TabIcon
              name={focused ? "play-circle" : "play-circle-outline"}
              size={size}
              color={color}
              focused={focused}
            />
          ),
          tabBarLabel: ({ focused }) => (
            <TabLabel title="Studio" focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="financas"
        options={{
          title: "Finance",
          tabBarIcon: ({ focused, color, size }) => (
            <TabIcon
              name={focused ? "wallet" : "wallet-outline"}
              size={size}
              color={color}
              focused={focused}
            />
          ),
          tabBarLabel: ({ focused }) => (
            <TabLabel title="Finance" focused={focused} />
          ),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: "Account",
          tabBarIcon: ({ focused, color, size }) => (
            <TabIcon
              name={focused ? "person-circle" : "person-circle-outline"}
              size={size}
              color={color}
              focused={focused}
            />
          ),
          tabBarLabel: ({ focused }) => (
            <TabLabel title="Account" focused={focused} />
          ),
        }}
      />
    </Tabs>
  );
}
