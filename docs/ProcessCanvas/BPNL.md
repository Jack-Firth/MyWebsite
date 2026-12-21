# BPNL: Business Process Notation Language

BPNL is plain text that draws a BPMN-style swimlane map, in the way DBML draws a database diagram. A file is a `Process` block followed by one line per step.

## Example

```
Process erams_approval {
	name: "ERAMS"
	status: "To be"
	lanes {
		HOC: "HOC"
		I: "Initiator (Work Sponsor)"
		A: "Approvers"
	}
}

/* Initiator completes and submits;
   approvers review */
\> ERAMS required [I]
-> Engage with relevant parties
-> #erams Complete ERAMS {"sections": ["Env Team and Water Management", "Environmental, Reservoir and Water Management", "TBC"]}
	*> A yes answer opens a box for more information
-> Submit for approval
-> Review request [A] {"type": "user", "sla": "5 working days"}
G> Approve?
	Y>
		-> Approval received [I]
		-> Inform HOC [HOC]
		/> Plant can be released
	N> |Changes needed|
		G< @erams   // back for rework
```

## 1. Process block

```
Process <id> {
	name: "<display name>"
	color: "<colour>"          // optional: tints the process frame
	group: "<group name>"      // optional: draws a group frame around processes that share it
	tags: "<tag>, <tag>"       // optional: filter the board by tag
	links: "<id>, <id>"        // optional: related processes, drawn as dashed lines
	<key>: "<value>"           // any other metadata: owner, status, version…
	lanes {
		<code>: "<lane name>" [color: <colour>]  // in drawing order; colour optional
	}
}
```

| Item | Rule |
|---|---|
| `<id>` | Letters, digits and `_`. Other processes link to this one with it (see `P>`). |
| `group` | Puts the process in a group. The canvas draws one frame around every process in the same group (drag its title bar to move them all, drag a process in or out to change its group). The process list and Explorer show processes by group, and **Arrange** gives each group its own rows. |
| `tags` | Comma-separated tags, shown on the frame. Click a tag in Explorer or the details pane to show only the processes that carry it. |
| `links` | Comma-separated IDs (or names) of related processes. A dashed teal line joins the frames, and both details panes list the link. A link to a process that isn't on the board is a warning. A `P>` step whose title or `"process"` names another process links to it too. |
| `name` | Title of the pool. Defaults to `<id>`. |
| `lanes` | Sets the lane order. The code is what goes in `[ ]`. Lanes with no steps are still drawn. |
| Other keys | Kept as process metadata and shown in the details panel |

Short blocks can go on one line, which is quicker to type in a meeting:

```
Process leave { name: "Leave request" lanes { E: "Employee" M: "Manager" } }
```

The details panel always writes the block back out on separate lines.

One process per file. A file without a `Process` block is still valid: lanes then appear in the order they're first used.

## 2. Step lines

```
XX |label| #id AAA [P] @S {JS}
```

| Part | Required | Meaning |
|---|---|---|
| `XX` | Yes | Marker: the kind of BPMN element (section 3) |
| `\|label\|` | No | Label on the line coming into this step, e.g. `N> \|Not required, still proceed\|` |
| `#id` | No | A short, unique ID for the step (section 4) |
| `AAA` | Mostly | Title: the text on the shape. Path markers can leave it out. |
| `[P]` | No | Lane code from `lanes`. Without it, the step stays in the lane of the step before. It can also carry settings, as in Dataverse Diagram: `[P, color: red]`, or `[color: red]` to colour a step without changing its lane. |
| `@S` | No | This step is an input into step S: a line is drawn from this step to S. `@S @T` gives two. |
| `{JS}` | No | JSON object of extra information. It must come last. It can run over several lines until the braces balance. |

The parts always come in this order. The title ends at the first ` [`, ` @`, ` {` or the end of the line.

### How lines connect

| Layout | Meaning |
|---|---|
| Same indent | Sequence flow, top to bottom |
| One level deeper | Hangs off the line above. The next line at the outer indent carries on from that line. |
| Under a gateway | Each child is one path out of the gateway |
| `@S` | Flows forward into S (a join, or an input) |
| `G< @S` | Flows back to S. Drawn underneath the steps as a loop. |

Start and end events are the ends of a flow:

- Nothing flows **into** a start event `\>`. A `\>` part-way down the steps begins a new flow.
- Nothing flows **out of** an end event `/>`. The next line at the same indent begins a new flow with no line from the end event, so give it its own `\>`.

Indent with tabs or spaces, but consistently.

## 3. Markers

| Marker | Element |
|---|---|
| `\>` | Start event (optional; added before the first step if missing) |
| `->` | Task |
| `P>` | Sub-process, or a call to another process: `P> Complete AP {"process": "ap_process"}` |
| `G>` | Gateway (exclusive decision) |
| `Y>` `N>` | Yes and no paths, for a basic two-way gateway |
| `0>` `1>` `2>` … | No path, Yes 1 path, Yes 2 path… for gateways with more than two paths |
| `+>` | Parallel gateway: every path under it runs. Its `1>` `2>` paths are unlabelled unless given a `\|label\|`. |
| `!>` | Error path: runs if the step above fails. Drawn red and dashed, labelled "on error" unless given a `\|label\|`. |
| `D>` | Document (data object). Its outgoing lines are data flows by default. With `@S` it's a standalone input into S: it doesn't join the sequence, so the next line carries on from the step before it. |
| `*>` | Note on the step above. It isn't part of the flow. |
| `/>` | Terminate (end event) |
| `G< @S` | Return to S |

A path marker (`Y>`, `N>`, `0>`, `1>`, `!>`) with no title is only a label. The lines indented under it start the path. With a title, it is also a task.

### Flow modifiers

A modifier goes in front of the marker and sets the type of the line coming into the step.

| Prefix | Line | Drawn as |
|---|---|---|
| (none) | Sequence flow | Solid arrow |
| `_` | Message flow | Dashed, circle at the start. `_>` on its own is a message event. |
| `=` | Data flow | Dotted. This is the default out of `D>`. |

### Comments

| Syntax | Scope |
|---|---|
| `// text` | To the end of the line. It must start the line or follow a space, and doesn't count inside JSON strings, so `https://` is safe. |
| `/* … */` | Any span, across lines, as in SQL. It can't be nested. |

## 4. Colours

| Where | How |
|---|---|
| A step | `-> Escalate [HOC, color: red]`, or `{"color": "red"}` in its JSON |
| A lane | `HOC: "HOC" [color: orange]` in the `lanes` block |
| The process frame | `color: "teal"` in the Process block |
| A note | `*> Check this [color: yellow]`. Notes take Dataverse Diagram's sticky-note colours: yellow, blue, green, pink, purple or grey (the default). |

Colours are the same names as Dataverse Diagram (blue, navy, teal, green, lime, gold, orange, red, pink, purple, grey, brown, black) or a hex code such as `#0f6cbd`. Steps get a light tint of the colour with a border in the full colour. Lanes without a colour cycle through a default set. An unknown colour is a warning.

## 5. IDs and references

`@` is the only way to point at a step. Braces are only ever JSON.

### Giving a step an ID

```
-> #rr_ap Review request [AP]
```

- An ID is `#` and then letters, digits, `_` or `-`, straight after the marker (and after `|label|` if there is one).
- IDs must be unique within the process.
- They're optional. Add one when a title repeats, is long, or might be renamed.
- The ID isn't shown on the shape. It shows in the details panel.

### Pointing at a step

| Form | Finds |
|---|---|
| `@rr_ap` | The step with that ID |
| `@Review request` | The step with that title (not case-sensitive). The nearest one above wins, then the first one below. |
| `@ap_process.rr_ap` | **Later:** a step in another process, by process ID and step ID |

A reference runs until the next ` @`, ` {` or the end of the line, so titles with spaces work. An ID match always beats a title match. Finding no step is an error. A title that matches more than one step is a warning, with a suggestion to add an `#id`.

### Example: repeated titles

```
-> #rr_pt Review request [PT]
G> Check passed?
	N>
		-> Review and resubmit [I] @rr_pt
...
-> #rr_ap Review request [AP]
G> Clarification required?
	N>
		G< @rr_pt   // unambiguous, even though both are "Review request"
```

## 6. JSON `{JS}`

This is free-form, but these keys are understood:

| Key | Effect |
|---|---|
| `type` | Task icon: `user`, `service`, `send`, `receive`, `script`, `manual`, `rule` |
| `loop` | Loop marker; the value says what is looped over |
| `trigger` | On `\>`, picks the start icon: schedule, message or data change |
| `process` | On `P>`, the `Process` ID it calls |
| `color` | Colour of the step (section 4) |
| `pa` | Power Automate details on imported flows (below) |
| `list` | The SharePoint list a typed step uses, with `reads`, `writes` and `filters` naming its columns (section 11) |

Everything else (`sla`, `when`, `owner`, `stage gate`…) shows in the details panel.

### Imported Power Automate flows

Each action's details go under `pa`, and its action name becomes the step's `#id`:

```
-> #Mark_as_rejected Mark as rejected [F] {
	"type": "service",
	"pa": {
		"connector": "shared_commondataserviceforapps",
		"operation": "UpdateRecord",
		"table": "rdp_workpackages",
		"row": "@triggerOutputs()?['body/rdp_workpackageid']",
		"set": {
			"statuscode": 100000003,
			"rdp_rejectionreason": "@body('Start_and_wait_for_an_approval')?['responses'][0]?['comments']"
		}
	}
}
```

Using the action name as the ID means every step can be referenced unambiguously, and the BPNL lines up with the flow's run history.

### Linking a stage to the flows that automate it

Add `"flows"` to a step's JSON with the names of the Power Automate flows behind it:

```
-> Approve work package [V] {"flows": ["Work package approval"]}
```

The step gets a ⚡ badge, and a dotted line runs to each flow's frame when the flow is on the board. Turn the lines off in **Display > Stage → flow links**. You can link from either side in the details pane: **Automated by** on a stage, or **Process stages** on an imported flow. Both write this key, so the link travels with the BPNL. `"flow": "name"` also works for a single flow.

## 7. Errors and warnings

| Problem | Level |
|---|---|
| Line with no marker (other than inside the Process block or a comment) | Error |
| `@` points at no step | Error |
| Duplicate `#id` | Error |
| JSON that doesn't parse, or braces that never close | Error |
| `@Title` matches more than one step | Warning (add an `#id`) |
| `[P]` not in `lanes` | Warning |
| Path marker not under a gateway | Warning |
| Indented more than one level past the line above | Warning |
| Lines under a `*>` note | Warning (ignored) |
| Colour name not recognised | Warning |

## 8. Boards

A board can hold any number of processes. Each process is one frame with its own BPNL, whether it was typed or generated from an imported Power Automate flow. Selecting a frame or any step in it shows that process's code in the left pane. The `.bpnl` files are one process each; **Export > BPNL of every process** zips them all up.

Renaming or recolouring a process, lane or step in the details panel edits the BPNL, so the code stays the single source of truth. Re-importing a Power Automate solution regenerates that flow's code, but keeps your layout.

## 9. Business rules

Importing a solution also reads its **business rules**: their table, scope (entity, all forms or a form), status, conditions and actions. They're listed by table in the Explorer, and each one opens in the details pane. Steps from a flow that use a table show that table's rules.

**Map on the board** turns a rule into a process:

```
\> rdp_workpackage form loads or a field changes
G> rdp_budget > 50000 and rdp_status is 100000001?
	Y>
		-> Make rdp_justification business required
	N>
		-> Lock rdp_value
```

Choice values show as their numbers, because a solution export doesn't include the labels for columns it doesn't own.

## 10. Importing other diagrams

**Import** turns diagrams from other tools into BPNL, one process per pool or page. Check the result, then tidy it in the code.

| Source | How it's read |
|---|---|
| BPMN 2.0 `.bpmn` / `.xml` (Camunda, Signavio, Bizagi, Visio BPMN export) | Exact: events, tasks and their types, gateways, lanes, pools, annotations, message flows |
| Visio `.vsdx` | Shapes by master name (process, decision, start/end, document), connectors, swimlanes |
| draw.io / diagrams.net `.drawio` | Shapes by style, edges with labels, swimlanes; compressed files work |
| Microsoft Whiteboard page `.html` (and its comments `.json`) | Exact from the board: shapes and their text, arrows, sticky notes with their authors, pill tags (a pill on its own is the key for its colour, so `"Weeks to Approve": "2 weeks"`), and comments. Each frame and each arrowed map becomes its own process; steps in a frame with no arrows are joined in reading order. Pictures and ink are left out |
| PDF or SVG export (Miro, Whiteboard, Lucid, PowerPoint) | Best effort from the drawing: boxes, diamonds, circles, documents, lines with arrowheads, lane bands, nearby labels |
| Image `.png` / `.jpg` | Reads the text only (OCR), so you get a list of steps in reading order to arrange yourself |

How drawings map to BPNL:

- A step with no line into it becomes the start of a flow (`\>`).
- Branches become `Y>`/`N>` when labelled yes and no, otherwise `1>`, `2>`… with `|label|`.
- Lines back to an earlier step become `G< @id`, and IDs are added only where something points at a step.
- Callouts and boxes with no lines become `*>` notes, or `D>` inputs where they point at a step.
- Diagrams that hold text as outlines (some PDF exports) come in with blank titles. Export with text kept, or use BPMN.

## 11. SharePoint lists and columns

Moving an app from SharePoint lists to Dataverse starts with knowing which steps use which columns. Process Canvas works this out from every process on the board, so it covers mapped flows and processes you type:

- **Flows:** SharePoint triggers and actions (Get items, Get item, Create item, Update item, Delete item, Send an HTTP request to SharePoint). Columns come from what an action writes (`item/Status/Value`), its Filter Query and Order By, and every expression that reads a list step's output, such as `items('Apply_to_each')?['Status']?['Value']`, `outputs('Get_item')?['body/LineManager/Email']` or `triggerOutputs()?['body/Title']`.
- **Typed steps:** name the list and its columns in the step's JSON:

```
-> Approve the project [M] {"list": "Projects", "reads": "Status, Budget", "writes": "Approved", "filters": "Region"}
```

The **Explorer** lists every SharePoint list on the board. Open one to see its columns, marked Write, Read, Filter or Sort, and the steps that use it. Open a column to see every step that touches it, across every process: the steps get a pink outline on the board, and clicking one selects it. A selected step's details show its list and columns too. **.csv** exports the whole trace (list, column, process, step, how) as a spreadsheet for planning the migration.

Flows often know a list only by its ID or an environment variable. Process Canvas names it from a canvas app in the same solution that uses it, then from the step titles (`Get items - Time Sheet Entries`). Entries with the same sure name (yours, a canvas app's, an environment variable's or a list title) count as one list; give two entries the same name in the list's details to join them.

If the site's lists are drawn in Dataverse Diagram (Import ▸ SharePoint lists) and a list there has the same name, each column shows its type from the diagram, columns the diagram doesn't have are flagged, and links open the table.

