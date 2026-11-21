import { createLibrary } from "@openuidev/react-lang";
import type { ComponentRenderer } from "@openuidev/react-lang";
import { StatementAnchor } from "./context.tsx";
import { BarChart, LineChart, Sparkline } from "./components/charts.tsx";
import { Code, Diff } from "./components/code.tsx";
import { Flow } from "./components/diagram.tsx";
import { Choice, Input } from "./components/interactive.tsx";
import { Card, Callout, Heading, Row, Separator, Stack, Text } from "./components/layout.tsx";
import { Markdown } from "./components/markdown.tsx";
import { Image } from "./components/media.tsx";
import { Progress } from "./components/progress.tsx";
import { Compare, KV, List, Steps, Table, Tree } from "./components/structured.tsx";
import type { PairttyComponent } from "./library.ts";
import type { StatementId } from "@pairtty/store/types";

/** Every component, in guide order. Validation, rendering, the guide and the tests all read this list. */
export const COMPONENTS: PairttyComponent[] = [
  Stack,
  Row,
  Card,
  Heading,
  Text,
  Separator,
  Callout,
  Markdown,
  Table,
  List,
  KV,
  Steps,
  Tree,
  Compare,
  Flow,
  BarChart,
  Sparkline,
  LineChart,
  Progress,
  Code,
  Diff,
  Image,
  Choice,
  Input,
];

export const registry: Record<string, PairttyComponent> = Object.fromEntries(COMPONENTS.map((c) => [c.name, c]));

const anchored = (name: string, Inner: ComponentRenderer<any>): ComponentRenderer<any> =>
  function Statement(p) {
    if (!p.statementId) return <Inner {...p} />;
    return (
      <StatementAnchor id={p.statementId as StatementId} kind={name} props={p.props}>
        <Inner {...p} />
      </StatementAnchor>
    );
  };

const groups = new Map<string, string[]>();
for (const c of COMPONENTS) groups.set(c.group, [...(groups.get(c.group) ?? []), c.name]);

/** The react-lang library. Each renderer is wrapped so statements report the rows they occupy. */
export const library = createLibrary({
  root: "Stack",
  components: COMPONENTS.map((c) => ({ ...c, component: anchored(c.name, c.component) })),
  componentGroups: [...groups].map(([name, components]) => ({ name, components })),
});
