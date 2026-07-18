export type CommandContext = 'app' | 'library' | 'workspace' | 'editor2d' | 'editor3d';
export type CommandCategory = 'Application' | 'Projects' | 'Workspace' | 'Edit' | 'Drawing' | 'View' | 'Layers' | '3D';

export interface CommandDefinition {
  id: string;
  label: string;
  description: string;
  keywords: readonly string[];
  category: CommandCategory;
  context: CommandContext;
  visibility: { palette: boolean; menu: boolean };
  repeat: 'allow' | 'disallow';
  defaultShortcuts: readonly string[];
}

const command = <Definition extends CommandDefinition>(definition: Definition) => definition;

export const COMMANDS = [
  command({ id: 'app.commandPalette', label: 'Command palette', description: 'Search and run available commands.', keywords: ['commands', 'search', 'actions'], category: 'Application', context: 'app', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: ['Mod+K'] }),
  command({ id: 'app.shortcutSettings', label: 'Keyboard shortcuts', description: 'View and edit local keyboard shortcuts.', keywords: ['keys', 'bindings', 'settings'], category: 'Application', context: 'app', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'project.new', label: 'New project', description: 'Create a blank local floor plan.', keywords: ['create', 'blank', 'plan'], category: 'Projects', context: 'library', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'project.openArchive', label: 'Open project file', description: 'Restore a local .floorplannito project file.', keywords: ['import', 'archive', 'restore', 'backup'], category: 'Projects', context: 'library', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'help.homeTour', label: 'Show library tour', description: 'Replay the project library tour.', keywords: ['help', 'guide', 'onboarding'], category: 'Application', context: 'library', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'workspace.back', label: 'Back to projects', description: 'Save pending changes and return to the project library.', keywords: ['home', 'leave', 'library'], category: 'Workspace', context: 'workspace', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'project.save', label: 'Save now', description: 'Flush pending changes to browser-local storage.', keywords: ['persist', 'local', 'flush'], category: 'Projects', context: 'workspace', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: ['Mod+S'] }),
  command({ id: 'project.export', label: 'Export', description: 'Export a project backup, SVG, or PNG.', keywords: ['download', 'backup', 'image'], category: 'Projects', context: 'workspace', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'help.editorTour', label: 'Show editor tour', description: 'Replay the floor plan editor tour.', keywords: ['help', 'guide', 'workspace'], category: 'Application', context: 'workspace', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'view.plan2d', label: '2D plan', description: 'Switch to the editable 2D plan.', keywords: ['plan', 'editor'], category: 'View', context: 'workspace', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'view.preview3d', label: '3D preview', description: 'Switch to the read-only 3D preview.', keywords: ['three dimensional', 'preview'], category: 'View', context: 'workspace', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'edit.undo', label: 'Undo', description: 'Undo the most recent document edit.', keywords: ['history', 'revert'], category: 'Edit', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: ['Mod+Z'] }),
  command({ id: 'edit.redo', label: 'Redo', description: 'Restore the most recently undone document edit.', keywords: ['history', 'restore'], category: 'Edit', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: ['Mod+Shift+Z'] }),
  command({ id: 'selection.duplicate', label: 'Duplicate selection', description: 'Duplicate the selected editable entities.', keywords: ['copy', 'clone'], category: 'Edit', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: ['Mod+D'] }),
  command({ id: 'selection.delete', label: 'Delete selection', description: 'Delete the selected editable entities.', keywords: ['remove'], category: 'Edit', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: ['Delete', 'Backspace'] }),
  command({ id: 'selection.nudge.left', label: 'Nudge left', description: 'Move the selection left by 0.01 metres.', keywords: ['move', 'small'], category: 'Edit', context: 'editor2d', visibility: { palette: true, menu: false }, repeat: 'allow', defaultShortcuts: ['ArrowLeft'] }),
  command({ id: 'selection.nudge.right', label: 'Nudge right', description: 'Move the selection right by 0.01 metres.', keywords: ['move', 'small'], category: 'Edit', context: 'editor2d', visibility: { palette: true, menu: false }, repeat: 'allow', defaultShortcuts: ['ArrowRight'] }),
  command({ id: 'selection.nudge.up', label: 'Nudge up', description: 'Move the selection up by 0.01 metres.', keywords: ['move', 'small'], category: 'Edit', context: 'editor2d', visibility: { palette: true, menu: false }, repeat: 'allow', defaultShortcuts: ['ArrowUp'] }),
  command({ id: 'selection.nudge.down', label: 'Nudge down', description: 'Move the selection down by 0.01 metres.', keywords: ['move', 'small'], category: 'Edit', context: 'editor2d', visibility: { palette: true, menu: false }, repeat: 'allow', defaultShortcuts: ['ArrowDown'] }),
  command({ id: 'selection.nudgeLarge.left', label: 'Nudge left (large)', description: 'Move the selection left by 0.1 metres.', keywords: ['move', 'large'], category: 'Edit', context: 'editor2d', visibility: { palette: true, menu: false }, repeat: 'allow', defaultShortcuts: ['Shift+ArrowLeft'] }),
  command({ id: 'selection.nudgeLarge.right', label: 'Nudge right (large)', description: 'Move the selection right by 0.1 metres.', keywords: ['move', 'large'], category: 'Edit', context: 'editor2d', visibility: { palette: true, menu: false }, repeat: 'allow', defaultShortcuts: ['Shift+ArrowRight'] }),
  command({ id: 'selection.nudgeLarge.up', label: 'Nudge up (large)', description: 'Move the selection up by 0.1 metres.', keywords: ['move', 'large'], category: 'Edit', context: 'editor2d', visibility: { palette: true, menu: false }, repeat: 'allow', defaultShortcuts: ['Shift+ArrowUp'] }),
  command({ id: 'selection.nudgeLarge.down', label: 'Nudge down (large)', description: 'Move the selection down by 0.1 metres.', keywords: ['move', 'large'], category: 'Edit', context: 'editor2d', visibility: { palette: true, menu: false }, repeat: 'allow', defaultShortcuts: ['Shift+ArrowDown'] }),
  command({ id: 'drawing.cancel', label: 'Cancel drawing', description: 'Cancel the current drawing operation and return to Select.', keywords: ['escape', 'reset', 'stop'], category: 'Drawing', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: ['Escape'] }),
  command({ id: 'drawing.finish', label: 'Finish drawing', description: 'Accept active numeric drawing input, or finish the current wall run and return to Select.', keywords: ['enter', 'complete', 'wall', 'length'], category: 'Drawing', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: ['Enter'] }),
  command({ id: 'tool.select', label: 'Select', description: 'Select and move plan entities.', keywords: ['pointer', 'cursor'], category: 'Drawing', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: ['V'] }),
  command({ id: 'tool.wall', label: 'Wall', description: 'Draw connected straight walls.', keywords: ['line', 'room'], category: 'Drawing', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: ['W'] }),
  command({ id: 'tool.rectangle-room', label: 'Rectangle room', description: 'Drag two diagonal corners to add four measured walls.', keywords: ['room', 'rectangle', 'four walls'], category: 'Drawing', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'tool.door', label: 'Door', description: 'Place a door on an existing wall.', keywords: ['opening'], category: 'Drawing', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'tool.window', label: 'Window', description: 'Place a window on an existing wall.', keywords: ['opening'], category: 'Drawing', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'tool.furniture', label: 'Furniture', description: 'Choose and place a furniture item.', keywords: ['item', 'catalog'], category: 'Drawing', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'tool.dimension', label: 'Dimension', description: 'Add a persistent measured dimension.', keywords: ['measurement', 'annotation'], category: 'Drawing', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'tool.label', label: 'Label', description: 'Add a text label to the plan.', keywords: ['text', 'annotation'], category: 'Drawing', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'tool.split', label: 'Split wall', description: 'Click on a wall to split it into two walls at that point.', keywords: ['cut', 'divide', 'wall'], category: 'Drawing', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'edit.mergeWalls', label: 'Merge walls', description: 'Merge two selected collinear walls that share a vertex into a single wall.', keywords: ['join', 'combine', 'collinear'], category: 'Edit', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'tool.measure', label: 'Measure', description: 'Measure a temporary distance.', keywords: ['distance', 'ruler'], category: 'Drawing', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'project.importReference', label: 'Import plan', description: 'Import a local image or PDF reference plan.', keywords: ['background', 'pdf', 'image', 'trace'], category: 'Projects', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'background.calibrate', label: 'Calibrate scale', description: 'Calibrate the selected reference background from two points.', keywords: ['distance', 'scale', 'reference'], category: 'Drawing', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'view.fit', label: 'Fit plan', description: 'Fit the plan contents in the 2D viewport.', keywords: ['center', 'all'], category: 'View', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'view.zoomIn', label: 'Zoom in', description: 'Increase the 2D viewport zoom.', keywords: ['magnify', 'closer'], category: 'View', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'allow', defaultShortcuts: [] }),
  command({ id: 'view.zoomOut', label: 'Zoom out', description: 'Decrease the 2D viewport zoom.', keywords: ['magnify', 'farther'], category: 'View', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'allow', defaultShortcuts: [] }),
  command({ id: 'layer.add', label: 'Add layer', description: 'Add a floor layer above the active layer.', keywords: ['floor', 'level'], category: 'Layers', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'layer.rename', label: 'Rename layer', description: 'Rename the active floor layer.', keywords: ['floor', 'level', 'name'], category: 'Layers', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'layer.delete', label: 'Delete layer', description: 'Delete the active layer and all entities on it.', keywords: ['floor', 'level', 'remove'], category: 'Layers', context: 'editor2d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'view.3d.activeLevel', label: 'Show active level', description: 'Show only the active visible level in 3D.', keywords: ['floor', 'single'], category: '3D', context: 'editor3d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'view.3d.visibleLevels', label: 'Show all visible levels', description: 'Show every visible level in 3D.', keywords: ['floors', 'all'], category: '3D', context: 'editor3d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'view.3d.autoCutaway', label: 'Auto cutaway', description: 'Hide camera-facing room walls automatically.', keywords: ['walls', 'interior'], category: '3D', context: 'editor3d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'view.3d.showAll', label: 'Show all walls', description: 'Disable the automatic 3D wall cutaway.', keywords: ['walls', 'exterior'], category: '3D', context: 'editor3d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
  command({ id: 'view.3d.resetCamera', label: 'Reset 3D camera', description: 'Frame the visible plan with the default 3D camera.', keywords: ['view', 'frame', 'center'], category: '3D', context: 'editor3d', visibility: { palette: true, menu: true }, repeat: 'disallow', defaultShortcuts: [] }),
] as const;

export type CommandId = typeof COMMANDS[number]['id'];

export const COMMAND_BY_ID = new Map<CommandId, typeof COMMANDS[number]>(COMMANDS.map((definition) => [definition.id, definition]));

export const FIXED_GESTURES = [
  { gesture: 'Space + drag', label: 'Pan the 2D plan', description: 'Hold Space and drag the canvas. This fixed gesture is not an editable one-shot command.' },
  { gesture: 'Shift', label: 'Constrain or extend', description: 'Hold Shift while drawing to constrain walls, or while clicking entities to extend the selection.' },
  { gesture: 'Type a length', label: 'Set drawing length', description: 'After anchoring a wall or rectangle room, type a digit to enter an exact wall length or rectangle diagonal.' },
  { gesture: 'Tab', label: 'Lock drawing angle', description: 'During an anchored wall or rectangle room draft, press Tab to toggle the current bearing lock. Shift+Tab remains focus navigation.' },
] as const;

// Commands requiring a particular project card, layer row, property value, or
// form payload stay with that target. The catalog intentionally covers global
// no-argument actions; those target-specific actions are not palette commands.
export const TARGET_SPECIFIC_ACTIONS_ARE_DIRECT = true;
