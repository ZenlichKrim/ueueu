/* Shared project model: v1 monophonic maps migrate without losing old projects. */
(function (g) {
  let serial = 0;
  function id() {
    return "n" + Date.now().toString(36) + (serial++).toString(36);
  }
  function notes(track) {
    if (!Array.isArray(track.notes))
      track.notes = Object.entries(track.notes || {}).map(([step, midi]) => ({
        id: id(),
        step: +step,
        midi: +midi,
        length: 1,
        velocity: 0.9,
      }));
    return track.notes;
  }
  function steps(project) {
    return Math.max(16, Math.min(256, (project.bars || 4) * 16));
  }
  function at(track, step) {
    return notes(track).filter((n) => n.step === step);
  }
  function migrate(project) {
    if (project.type === "vocoder") {
      project.type = "mashup";
      project.legacyVocoder = true;
      project.audioTracks = project.audioTracks || [];
      const padIds = (project.vocState?.pads || [])
        .map((p) => p.bufferId)
        .filter(Boolean);
      if (project.voiceId) padIds.push(project.voiceId);
      if (!project.legacyAssets) project.legacyAssets = [...new Set(padIds)];
    }
    project.audioTracks = project.audioTracks || [];
    project.bars = project.bars || 4;
    project.swing = project.swing || 0;
    project.tracks ??= [];
    project.tracks.forEach(notes);
    return project;
  }
  function swingTime(project, step, stepDuration) {
    return step % 2 ? stepDuration * (project.swing || 0) * 0.65 : 0;
  }
  g.StudioModel = { id, notes, steps, at, migrate, swingTime };
})(window);
