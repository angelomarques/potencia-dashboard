import { Link } from "expo-router";
import { Pressable, Text } from "react-native";
import { Card, Heading, Screen, Subcopy } from "../../../components/ui";
import { DASHBOARD_PROJECTS } from "../../../lib/projects";
import { colors } from "../../../lib/theme";

export default function ProjectsScreen() {
  return (
    <Screen>
      <Heading>Projects</Heading>
      <Subcopy>Open a workspace board from the live Next.js API.</Subcopy>
      {DASHBOARD_PROJECTS.map((project) => (
        <Link key={project.slug} href={`/board/${project.slug}`} asChild>
          <Pressable>
            <Card>
              <Heading>{project.name}</Heading>
              <Subcopy>{project.tagline}</Subcopy>
              <Text style={{ color: colors.primary, fontWeight: "700" }}>
                Open board
              </Text>
            </Card>
          </Pressable>
        </Link>
      ))}
    </Screen>
  );
}
