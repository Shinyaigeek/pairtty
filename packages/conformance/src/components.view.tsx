import {
  createLibrary,
  defineAction,
  defineComponent,
  FormNameContext,
  useDataSources,
  useFormName,
  useSetFieldValue,
  useStateField,
  useTriggerAction,
  type ActionPlan,
  type ComponentRenderer,
  type Library,
} from "@openuidev/react-lang";
import { markReactive } from "@openuidev/lang-core";
import { Box, Text } from "ink";
import { useId } from "react";
import * as z from "zod";
import { useTarget } from "./host.view.tsx";

type Dict = Record<string, unknown>;
type Params = { properties?: Dict };

export type LibrarySpec = {
  root: string;
  schema: { $defs: Record<string, Params>; actions?: Record<string, { params: Params }> };
  components: Record<string, { signature: string; description: string }>;
};

const FIELD_CELLS = 20;
const TAG_COLORS: Record<string, string> = { gray: "gray", green: "green", red: "red" };

const text = (v: unknown) => (v == null ? "" : String(v));

const Stack: ComponentRenderer<Dict> = ({ props, renderNode }) => (
  <Box flexDirection={props.direction === "row" ? "row" : "column"} columnGap={2}>
    {renderNode(props.children)}
  </Box>
);

const Card: ComponentRenderer<Dict> = ({ props, renderNode }) => (
  <Box flexDirection="column" borderStyle="single" paddingX={1}>
    <Text bold>{text(props.title)}</Text>
    {renderNode(props.children)}
  </Box>
);

const Form: ComponentRenderer<Dict> = ({ props, renderNode }) => (
  <FormNameContext.Provider value={props.name as string}>
    <Box flexDirection="column">{renderNode(props.children)}</Box>
  </FormNameContext.Provider>
);

const Button: ComponentRenderer<Dict> = ({ props, statementId }) => {
  const triggerAction = useTriggerAction();
  const formName = useFormName();
  const inline = useId();
  const { ref, focused } = useTarget(statementId ?? inline, {
    kind: "button",
    activate: () => triggerAction(props.label as string, formName, props.action as ActionPlan),
  });
  return (
    <Box ref={ref} flexShrink={0} alignSelf="flex-start">
      <Text bold={props.variant === "primary"} inverse={focused}>
        [ {text(props.label)} ]
      </Text>
    </Box>
  );
};

const Input: ComponentRenderer<Dict> = ({ props, statementId }) => {
  const setFieldValue = useSetFieldValue();
  const formName = useFormName();
  const name = props.name as string;
  const field = useStateField(name, props.value);
  const value = text(field.value);
  const inline = useId();
  const { ref, focused, draft } = useTarget(statementId ?? inline, {
    kind: "input",
    value,
    // A bound $variable takes the plain value; a form field also records its componentType (fixtures README, "Action and form cases").
    commit: (typed) => (field.isReactive ? field.setValue(typed) : setFieldValue(formName, "input", name, typed)),
  });
  const shown = draft ?? value;
  return (
    <Box columnGap={1}>
      <Text>{name}:</Text>
      <Box ref={ref} minWidth={FIELD_CELLS} flexShrink={0}>
        <Text underline inverse={focused} dimColor={shown === ""}>
          {shown === "" ? text(props.placeholder) : shown}
        </Text>
      </Box>
    </Box>
  );
};

type Item = { props?: { value?: unknown; label?: unknown } };

const Select: ComponentRenderer<Dict> = ({ props }) => {
  const field = useStateField(props.name as string, props.value);
  const picked = ((props.items as Item[] | undefined) ?? []).find((item) => item?.props?.value === field.value);
  return (
    <Text>
      {text(props.name)}: ‹{text(picked?.props?.label ?? field.value)}›
    </Text>
  );
};

const Table: ComponentRenderer<Dict> = ({ props, renderNode }) => <Box columnGap={2}>{renderNode(props.columns)}</Box>;

const Col: ComponentRenderer<Dict> = ({ props }) => (
  <Box flexDirection="column" flexShrink={0}>
    <Text bold>{text(props.label)}</Text>
    {((props.data as unknown[] | undefined) ?? []).map((cell, i) => (
      <Text key={i}>{text(cell)}</Text>
    ))}
  </Box>
);

const COMPONENTS: Record<string, ComponentRenderer<Dict>> = {
  Stack,
  Card,
  Form,
  Button,
  Input,
  Select,
  Table,
  Col,
  Text: ({ props }) => <Text bold={props.variant === "heading"}>{text(props.text)}</Text>,
  Tag: ({ props }) => <Text color={TAG_COLORS[text(props.color)]}>({text(props.text)})</Text>,
  Metric: ({ props }) => (
    <Text>
      {text(props.label)}: <Text bold>{text(props.value)}</Text>
    </Text>
  ),
  SelectItem: ({ props }) => <Text>{text(props.label)}</Text>,
};

function propsOf({ properties = {} }: Params, bindable = new Set<string>()) {
  const shape = Object.keys(properties).map((key) => {
    const schema = z.any();
    if (bindable.has(key)) markReactive(schema);
    return [key, schema];
  });
  return z.object(Object.fromEntries(shape));
}

/** The fixtures' library.json as a library of Ink components. Only the prop keys and the bindable mark come from the file, as in upstream's runner. */
export function fixtureLibrary(spec: LibrarySpec): Library {
  const missing = Object.keys(spec.components).filter((name) => !COMPONENTS[name]);
  if (missing.length) throw new Error(`library.json has components this package does not draw: ${missing.join(", ")}`);
  const library = createLibrary({
    components: Object.entries(spec.components).map(([name, { signature, description }]) =>
      defineComponent({
        name,
        description,
        props: propsOf(spec.schema.$defs[name]!, new Set([...signature.matchAll(/(\w+)\??: \$binding</g)].map((m) => m[1]!))),
        component: COMPONENTS[name]!,
      }),
    ),
    actions: Object.entries(spec.schema.actions ?? {}).map(([name, a]) => defineAction({ name, description: "", params: propsOf(a.params) })),
    root: spec.root,
  });
  return { ...library, toJSONSchema: () => spec.schema } as unknown as Library;
}

// react-lang's React Native build does not export useOpenUI, which upstream's runner reads the store from.
export function StateProbe({ onState }: { onState: (state: Dict) => void }) {
  const sources = useDataSources();
  if (sources) onState(sources.state);
  return null;
}
