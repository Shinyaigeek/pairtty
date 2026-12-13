import { createLibrary, useStateField } from "@openuidev/react-lang";
import type { ComponentRenderer } from "@openuidev/react-lang";
import { Contained, StatementAnchor } from "./context.view.tsx";
import { BarChart, LineChart, Sparkline } from "./components/charts.view.tsx";
import { Code, Diff } from "./components/code.view.tsx";
import { Flow } from "./components/diagram.view.tsx";
import { Choice, Input } from "./components/interactive.view.tsx";
import { Card, Callout, Heading, Row, Separator, Stack, Text } from "./components/layout.view.tsx";
import { Markdown } from "./components/markdown.view.tsx";
import { Image } from "./components/media.view.tsx";
import { Progress } from "./components/progress.view.tsx";
import { Compare, KV, List, Steps, Table, Tree } from "./components/structured.view.tsx";
import type { Components } from "./config/config.model.ts";
import type { PairttyComponent } from "./library.model.ts";
import type { StatementId } from "@pairtty/store/doc/doc.model";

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

export const DEFAULTS: Components = { from: "the defaults", enabled: new Set(COMPONENTS.map((c) => c.name)), defines: new Map() };

// A bound `value` reaches the component and the viewer as what its $variable holds now, so a Choice starts on the option it is bound to.
const anchored = (name: string, Inner: ComponentRenderer<any>): ComponentRenderer<any> =>
  function Statement(p) {
    const bound = useStateField("value", p.props.value);
    const props = bound.isReactive ? { ...p.props, value: bound.value ?? null } : p.props;
    return (
      <Contained component={name} statement={p.statementId}>
        {p.statementId ? (
          <StatementAnchor id={p.statementId as StatementId} kind={name} props={props}>
            <Inner {...p} props={props} />
          </StatementAnchor>
        ) : (
          <Inner {...p} props={props} />
        )}
      </Contained>
    );
  };

const groups = new Map<string, string[]>();
for (const c of COMPONENTS) groups.set(c.group, [...(groups.get(c.group) ?? []), c.name]);

export const library = createLibrary({
  root: "Stack",
  components: COMPONENTS.map((c) => ({ ...c, component: anchored(c.name, c.component) })),
  componentGroups: [...groups].map(([name, components]) => ({ name, components })),
});
