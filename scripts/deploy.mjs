// Uploads the app in this repository to Make: creates whatever is missing and
// overwrites the rest, so running it twice leaves the same result.
//
//   MAKE_API_TOKEN=... MAKE_ZONE=eu2.make.com npm run deploy
//   npm run check     (reads and validates the files, sends nothing)
//
// It never deletes components and never asks Make to publish the app.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { Make } from '@makehq/sdk';

const root = fileURLToPath(new URL('..', import.meta.url));
const VERSION = 1;
const TYPE_IDS = { trigger: 1, action: 4, search: 9, universal: 12 };
// File name in this repository -> section name in the Make API.
const MODULE_SECTIONS = {
  communication: 'api',
  epoch: 'epoch',
  parameters: 'parameters',
  'mappable-parameters': 'expect',
  interface: 'interface',
  samples: 'samples',
};
const PARAMETER_SECTIONS = { communication: 'api', parameters: 'parameters' };

const text = (path) => readFileSync(join(root, path), 'utf8');
const json = (path) => {
  try {
    return JSON.parse(text(path));
  } catch (error) {
    throw new Error(`${path}: ${error.message}`);
  }
};
const folders = (path) =>
  readdirSync(join(root, path), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

/** The sections present in a component folder, as [apiSection, fileContents]. */
const sections = (folder, names) =>
  Object.entries(names)
    .filter(([file]) => existsSync(join(root, folder, `${file}.imljson`)))
    .map(([file, section]) => {
      json(`${folder}/${file}.imljson`);
      return [section, text(`${folder}/${file}.imljson`)];
    });

export function load() {
  const app = json('app.json');
  json('base.imljson');
  const connections = folders('connections').map((id) => ({
    id,
    ...json(`connections/${id}/connection.json`),
    sections: sections(`connections/${id}`, PARAMETER_SECTIONS),
  }));
  const rpcs = folders('rpcs').map((id) => ({
    id,
    ...json(`rpcs/${id}/rpc.json`),
    sections: sections(`rpcs/${id}`, PARAMETER_SECTIONS),
  }));
  const modules = folders('modules').map((id) => {
    const meta = json(`modules/${id}/module.json`);
    if (!TYPE_IDS[meta.typeId]) throw new Error(`modules/${id}: unknown typeId "${meta.typeId}"`);
    if (!connections.some((c) => c.id === meta.connection)) {
      throw new Error(`modules/${id}: unknown connection "${meta.connection}"`);
    }
    return { id, ...meta, sections: sections(`modules/${id}`, MODULE_SECTIONS) };
  });
  const grouped = json('groups.json').flatMap((g) => g.modules).sort();
  if (grouped.join() !== modules.map((m) => m.id).sort().join()) {
    throw new Error('groups.json does not list exactly the modules in modules/');
  }
  return { app, connections, rpcs, modules };
}

export async function deploy(make, { appName, log = console.log } = {}) {
  const { app, connections, rpcs, modules } = load();
  const sdk = make.sdk;

  // Make may append a suffix to the requested name, so match on it too.
  const wanted = appName || app.name;
  const matches = (await sdk.apps.list()).filter(
    (a) => a.name === wanted || (!appName && a.name.startsWith(`${app.name}-`) && a.label === app.label),
  );
  if (matches.length > 1) {
    throw new Error(`Several apps match "${wanted}": set MAKE_APP_NAME to one of ${matches.map((a) => a.name).join(', ')}`);
  }
  const info = { label: app.label, description: app.description, theme: app.theme, language: app.language, audience: app.audience };
  let name = matches[0]?.name;
  if (name) await sdk.apps.update(name, VERSION, info);
  else if (appName) throw new Error(`No app named "${appName}" in this Make account`);
  else ({ name } = await sdk.apps.create({ name: app.name, ...info }));
  log(`app ${name}`);

  await sdk.apps.setSection(name, VERSION, 'base', text('base.imljson'));
  // docs.md is what Make users see; README.md is for this repository.
  await sdk.apps.setDocs(name, VERSION, text('docs.md'));

  // Make names connections itself, so there is one per app and it is reused.
  const connectionNames = {};
  const remoteConnections = await sdk.connections.list(name);
  if (remoteConnections.length > 1 || connections.length > 1) {
    throw new Error('This script handles exactly one connection');
  }
  for (const c of connections) {
    let remote = remoteConnections[0]?.name;
    if (remote) await sdk.connections.update(remote, { label: c.label });
    else ({ name: remote } = await sdk.connections.create(name, { type: c.type, label: c.label }));
    for (const [section, body] of c.sections) await sdk.connections.setSection(remote, section, body);
    connectionNames[c.id] = remote;
    log(`connection ${remote}`);
  }
  const [defaultConnection] = Object.values(connectionNames);

  const haveRpcs = (await sdk.rpcs.list(name, VERSION)).map((r) => r.name);
  for (const r of rpcs) {
    if (!haveRpcs.includes(r.id)) await sdk.rpcs.create(name, VERSION, { name: r.id, label: r.label });
    await sdk.rpcs.update(name, VERSION, r.id, { label: r.label, connection: defaultConnection });
    for (const [section, body] of r.sections) await sdk.rpcs.setSection(name, VERSION, r.id, section, body);
    log(`rpc ${r.id}`);
  }

  const haveModules = (await sdk.modules.list(name, VERSION)).map((m) => m.name);
  for (const m of modules) {
    if (!haveModules.includes(m.id)) {
      await sdk.modules.create(name, VERSION, {
        name: m.id,
        typeId: TYPE_IDS[m.typeId],
        label: m.label,
        description: m.description,
        moduleInitMode: 'blank',
      });
    }
    await sdk.modules.update(name, VERSION, m.id, {
      label: m.label,
      description: m.description,
      connection: connectionNames[m.connection],
    });
    for (const [section, body] of m.sections) await sdk.modules.setSection(name, VERSION, m.id, section, body);
    log(`module ${m.id}`);
  }

  await sdk.apps.setSection(name, VERSION, 'groups', text('groups.json'));
  return name;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv.includes('--check')) {
    const { modules, rpcs, connections } = load();
    console.log(`OK: ${modules.length} modules, ${rpcs.length} RPC, ${connections.length} connection`);
  } else {
    const { MAKE_API_TOKEN, MAKE_ZONE, MAKE_APP_NAME } = process.env;
    if (!MAKE_API_TOKEN || !MAKE_ZONE) {
      console.error('Set MAKE_API_TOKEN and MAKE_ZONE (for example eu2.make.com).');
      process.exit(1);
    }
    await deploy(new Make(MAKE_API_TOKEN, MAKE_ZONE), { appName: MAKE_APP_NAME });
  }
}
