import * as path from 'path';
import { AgentAdapter } from './types';
import { writeText, pathExists, removeIfExists } from './_helpers';
import { writeManaged, removeManaged } from './managedFiles';

export const antigravityAdapter: AgentAdapter = {
  id: 'antigravity',
  displayName: 'Antigravity',
  async detectInstalled(root) {
    return await pathExists(path.join(root, '.agents')) || await pathExists(path.join(root, '.agent'));
  },
  async writeSkill({ root, name, body }) {
    const header = /^---\r?\n/.test(body) ? '' : `---\nname: ${name}\ndescription: ${JSON.stringify(`INI Brain ${name}`)}\n---\n`;
    return writeManaged(path.join(root, '.agents', 'skills', name, 'SKILL.md'), header + body);
  },
  async writeCommand({ root, name, body }) {
    return [await writeText(path.join(root, '.agents', 'commands', `${name}.md`), body)];
  },
  async writeAgentsFile({ root, body }) {
    return [await writeText(path.join(root, '.agents', 'rules', 'agents.md'), body)];
  },
  async removeSkill(root, name) {
    await removeManaged(path.join(root, '.agents', 'skills', name, 'SKILL.md'));
  },
  async removeCommand(root, name) {
    await removeIfExists(path.join(root, '.agents', 'commands', `${name}.md`));
  },
};
