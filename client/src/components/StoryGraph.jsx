import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Box, Button, Paper, Typography } from '@mui/material';
import { graphlib, layout } from '@dagrejs/dagre';
import { sceneTypeLabels } from './SceneForm.jsx';

// Every choice has its own edge, even if several choices lead to the same scene.
// Dagre lays out cycles and disconnected scenes too, so drafts need not be playable yet.
function layoutStory(scenes) {
  const graph = new graphlib.Graph({ multigraph: true });
  graph.setGraph({ rankdir: 'TB', nodesep: 32, ranksep: 52, edgesep: 24, marginx: 16, marginy: 16 });
  for (const scene of scenes) graph.setNode(scene.id, { width: 184, height: 66 });
  for (const scene of scenes) {
    for (const choice of scene.decisions) {
      if (!graph.hasNode(choice.targetSceneId)) continue;
      graph.setEdge(
        scene.id,
        choice.targetSceneId,
        {
          width: Math.min(204, 24 + choice.text.length * 7),
          height: 24,
          labelpos: 'c',
          text: choice.text,
        },
        choice.id,
      );
    }
  }
  layout(graph);
  return graph;
}

const position = ({ x, y, width, height }) => ({
  position: 'absolute',
  width,
  height,
  left: x - width / 2,
  top: y - height / 2,
});

function Diagram({ scenes, selectedId, onSelect }) {
  const marker = useId();
  const viewport = useRef(null);
  const graph = useMemo(() => layoutStory(scenes), [scenes]);
  const { width, height } = graph.graph();
  const edges = graph.edges();

  // Keep the selected scene in view without moving the editor page on small screens.
  useEffect(() => {
    const box = viewport.current;
    const node = selectedId && graph.node(selectedId);
    if (!node) return undefined;
    const center = () => {
      box.scrollLeft = node.x - box.clientWidth / 2;
      box.scrollTop = node.y - box.clientHeight / 2;
    };
    center();
    if (!globalThis.ResizeObserver) return undefined;
    const observer = new ResizeObserver(center);
    observer.observe(box);
    return () => observer.disconnect();
  }, [graph, selectedId]);

  return (
    <Box
      ref={viewport}
      tabIndex={0}
      role="group"
      aria-label="Propojení scén"
      sx={{ overflow: 'auto', maxHeight: '65vh', bgcolor: 'background.default', borderTop: 1, borderColor: 'divider' }}
    >
      <Box sx={{ position: 'relative', width, height, mx: 'auto' }}>
        <Box component="svg" width={width} height={height} aria-hidden sx={{ display: 'block' }}>
          <defs>
            {['normal', 'active'].map((state) => (
              <marker
                key={state}
                id={`${marker}-${state}`}
                markerWidth="7"
                markerHeight="7"
                refX="7"
                refY="3.5"
                orient="auto"
              >
                <Box
                  component="path"
                  d="M0 0 L7 3.5 L0 7 Z"
                  fill="currentColor"
                  sx={{ color: state === 'active' ? 'primary.main' : 'text.secondary' }}
                />
              </marker>
            ))}
          </defs>
          {edges.map((edge) => {
            const active = edge.v === selectedId;
            return (
              <Box
                key={edge.name}
                component="polyline"
                stroke="currentColor"
                fill="none"
                strokeWidth={active ? 2 : 1.5}
                strokeLinejoin="round"
                points={graph
                  .edge(edge)
                  .points.map(({ x, y }) => `${x},${y}`)
                  .join(' ')}
                markerEnd={`url(#${marker}-${active ? 'active' : 'normal'})`}
                sx={{ color: active ? 'primary.main' : 'text.secondary' }}
              />
            );
          })}
        </Box>
        {edges.map((edge) => {
          const label = graph.edge(edge);
          return (
            <Typography
              key={edge.name}
              component="span"
              variant="caption"
              title={label.text}
              noWrap
              sx={{
                ...position(label),
                lineHeight: '24px',
                textAlign: 'center',
                px: 0.75,
                borderRadius: 1,
                color: edge.v === selectedId ? 'primary.dark' : 'text.secondary',
                bgcolor: 'background.paper',
              }}
            >
              {label.text}
            </Typography>
          );
        })}
        {scenes.map((scene) => {
          const selected = scene.id === selectedId;
          return (
            <Button
              key={scene.id}
              variant="outlined"
              title={scene.name}
              onClick={() => onSelect(scene.id)}
              aria-label={`Zobrazit scénu ${sceneTypeLabels[scene.type]} ${scene.name}`}
              aria-pressed={selected}
              sx={{
                ...position(graph.node(scene.id)),
                flexDirection: 'column',
                px: 1.5,
                py: 0.5,
                borderWidth: selected ? 2 : 1,
                borderColor: selected ? 'primary.main' : 'divider',
                bgcolor: selected ? 'primary.light' : 'background.paper',
                '&:hover': { bgcolor: 'primary.light' },
              }}
            >
              <Typography
                component="span"
                variant="caption"
                color={scene.type === 'final' ? 'success.main' : 'text.secondary'}
              >
                {sceneTypeLabels[scene.type]}
              </Typography>
              <Typography
                component="span"
                variant="body2"
                color="text.primary"
                noWrap
                sx={{ maxWidth: '100%', fontWeight: 700 }}
              >
                {scene.name}
              </Typography>
            </Button>
          );
        })}
      </Box>
    </Box>
  );
}

export default function StoryGraph({ scenes, selectedId, onSelect }) {
  // Lay out large graphs on demand so the author can edit as soon as the text is loaded.
  const [open, setOpen] = useState(() => scenes.length <= 100);
  return (
    <Paper component="section" aria-label="Graf příběhu" variant="outlined" sx={{ mt: 3, overflow: 'hidden' }}>
      <Box
        sx={{
          px: 2,
          py: 1.5,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 1,
          flexWrap: 'wrap',
        }}
      >
        <Typography variant="h2" sx={{ fontSize: '1.05rem' }}>
          Graf příběhu
        </Typography>
        <Button size="small" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Skrýt graf' : 'Zobrazit graf'}
        </Button>
      </Box>
      {open && <Diagram scenes={scenes} selectedId={selectedId} onSelect={onSelect} />}
    </Paper>
  );
}
