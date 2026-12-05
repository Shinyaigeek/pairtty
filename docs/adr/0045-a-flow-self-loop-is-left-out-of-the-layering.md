# A Flow self-loop is left out of the layering

`Flow` lists an edge from a node to itself under the diagram and does not draw it. The layering still counted that edge, and an edge from a node to itself asks for the node to sit one layer below itself, so each pass moved the node down one layer. The edges into the node grew longer, and a node that a second path passed through ended up below its own successor, which left an edge with no segments and stopped the viewer with `Component Flow render failed`. The layering now ranks only the edges that join two different nodes, so a diagram with a self-loop has the same layout as the diagram without it.

## Consequences

- The viewer still exits when any one component fails to render. That is a separate decision.
