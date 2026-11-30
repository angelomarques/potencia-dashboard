# mobile-video-editor

Video production projects open a flowchart. Editing / scenes / animations open a clip editor session linked to a draft `youtube_videos` row.

## Paths

- Web: `/projects` → YouTube card → `/projects/youtube` (`data-testid="production-flow"`)
- Web: node `Open editor` → `/projects/youtube/nodes/{nodeId}` (`data-testid="video-editor-session"`)
- Mobile: Projects tab → `Open production flow` → `/flow/youtube` → `Open video editor` → `/editor/{nodeId}`

## Checks

1. Seeded project `youtube` has `kind=video_creation` and channel `ytch_empire_oddities`.
2. Flowchart lists research → script → narration/scenes → animations → editing.
3. Research does not open the editor (API 409).
4. Opening editing creates or reuses a draft video and empty composition.
5. Captions persist via `PATCH /api/video-editor/compositions/:videoId`.
6. Native Android ffmpeg export is out of Playwright; publish remains YouTube Manager.
