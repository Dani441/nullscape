/**
 * Generates docs/CONTENT.md from the content reference database so the
 * documentation always matches what the game ships. Run: npm run docs:content
 */
import { writeFileSync } from 'node:fs';
import { ENEMIES } from '../packages/shared/src/content/enemies';
import { UPGRADES } from '../packages/shared/src/content/upgrades';
import { CURSES } from '../packages/shared/src/content/curses';
import { ALTARS } from '../packages/shared/src/content/altars';
import { CLASSES } from '../packages/shared/src/content/classes';
import { PROGRESSION_EVENTS } from '../packages/shared/src/content/progression';
import type { ContentBase } from '../packages/shared/src/content/types';

const cell = (s: string | number | undefined | null) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const src = (c: ContentBase) => c.sources.map((s) => `[${s.label.replace(/^Official wiki: /, 'wiki: ')}](${s.url})`).join('<br>');
const status = (s: string) => ({ implemented: '✅ implemented', partial: '🟡 partial', planned: '⬜ planned', removed: '🗑 removed (original)' })[s] ?? s;

function summary(name: string, list: ContentBase[]) {
  const n = (s: string) => list.filter((x) => x.status === s).length;
  return `| ${name} | ${list.length} | ${n('implemented')} | ${n('partial')} | ${n('planned')} | ${n('removed')} |`;
}

let md = `# Content reference database

> Generated from \`packages/shared/src/content/*.ts\` by \`npm run docs:content\`. Do not edit by hand.
>
> Descriptions are our own paraphrases of public community documentation for the original Roblox game. Numbers marked as estimates in *Notes* were not documented publicly and were tuned by us.

| Category | Total | Implemented | Partial | Planned | Removed in original |
|---|---|---|---|---|---|
${summary('Enemies', ENEMIES)}
${summary('Upgrades', UPGRADES)}
${summary('Curses & greater curses', CURSES)}
${summary('Altars', ALTARS)}
${summary('Classes', CLASSES)}
${summary('Progression events', PROGRESSION_EVENTS)}

## Enemies

| Name | Min level | Cap | Behaviour | Status | Notes | Sources |
|---|---|---|---|---|---|---|
${ENEMIES.map((e) => `| **${e.name}** | ${e.minLevel} | ${e.maxStack} | ${cell(e.description)} | ${status(e.status)} | ${cell(e.notes)} | ${src(e)} |`).join('\n')}

## Classes

| Class | Unlock | Ability (E) | Alt ability (R) | Description | Status | Sources |
|---|---|---|---|---|---|---|
${CLASSES.map((c) => `| **${c.name}** | ${c.unlock.kind === 'free' ? 'Free' : c.unlock.kind === 'tripcoins' ? `${c.unlock.cost} Tripcoins` : cell(c.unlock.text)} | ${cell(c.ability)} | ${cell(c.altAbility)} | ${cell(c.description)} | ${status(c.status)} | ${src(c)} |`).join('\n')}

## Upgrades

Prices are Standard base prices; in-game price = \`ceil(base × √players)\`, ×1.15 on Extreme (multiplayer). \`?\` = undocumented (game uses 150).

| Upgrade | Category | Min level | Max stack | Base price | Requires | Effect | Status | Notes | Sources |
|---|---|---|---|---|---|---|---|---|---|
${UPGRADES.map((u) => `| **${u.name}** | ${u.category} | ${u.minLevel} | ${u.maxStack} | ${u.basePrice.map((p) => p ?? '?').join(' / ')} | ${cell((u.requires ?? []).join(', '))} | ${cell(u.description)} | ${status(u.status)} | ${cell(u.notes)} | ${src(u)} |`).join('\n')}

## Curses

| Curse | Type | Min level | Max stack | Requires enemy | Effect | Status | Notes | Sources |
|---|---|---|---|---|---|---|---|---|
${CURSES.map((c) => `| **${c.name}** | ${c.greater ? 'Greater' : 'Normal'} | ${c.minLevel} | ${c.maxStack} | ${c.requiresEnemy ?? ''} | ${cell(c.description)} | ${status(c.status)} | ${cell(c.notes)} | ${src(c)} |`).join('\n')}

## Altars

| Altar | Min level | Echoable | Effect | Status | Notes | Sources |
|---|---|---|---|---|---|---|
${ALTARS.map((a) => `| **${a.name}** | ${a.minLevel} | ${a.echoable ? 'yes' : 'no'} | ${cell(a.description)} | ${status(a.status)} | ${cell(a.notes)} | ${src(a)} |`).join('\n')}

## Progression events

| Event | Level | Effect | Status | Notes | Sources |
|---|---|---|---|---|---|
${PROGRESSION_EVENTS.map((p) => `| **${p.name}** | ${p.level}${p.levelBy ? ` (${Object.entries(p.levelBy).map(([d, l]) => `${d}: ${l ?? 'never'}`).join(', ')})` : ''} | ${cell(p.description)} | ${status(p.status)} | ${cell(p.notes)} | ${src(p)} |`).join('\n')}
`;

writeFileSync(new URL('../docs/CONTENT.md', import.meta.url), md);
console.log('docs/CONTENT.md written');
