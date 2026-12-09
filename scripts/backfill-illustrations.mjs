#!/usr/bin/env node
/**
 * Backfill hand-drawn illustrations for projects that were created before the
 * seed attached them (or whose illustrations were cleared).
 *
 *   node scripts/backfill-illustrations.mjs [projectId]
 */
import { attachIllustrations } from '../backend/src/illustration.ts';
import { listProjects, getProject } from '../backend/src/store.ts';

const only = process.argv[2];
const projects = only ? [getProject(only)].filter(Boolean) : listProjects();
let changed = 0;

for (const project of projects) {
  const existing = project.media?.illustrations || [];
  if (existing.length >= project.script.shots.length) {
    console.log(`skip  ${project.id}  (${existing.length}/${project.script.shots.length} 已有)`);
    continue;
  }
  const updated = await attachIllustrations(project);
  const count = updated.media?.illustrations?.length || 0;
  console.log(`fill  ${project.id}  ${count}/${project.script.shots.length}`);
  if (count) changed++;
}

console.log(`\n${changed} project(s) updated`);
