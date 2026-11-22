import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const { load } = createRequire(import.meta.url)('js-yaml') as { load: (source: string) => unknown };
const key = 'FIREBASE_CREDENTIALS_HOST_PATH';
const target = '/run/secrets/firebase-service-account.json';
const servicesUsingKey = ['backend', 'celery_worker', 'celery_beat'];
const literalFrontend = { VITE_API_BASE_URL: '/api/v1', VITE_USE_DJANGO_BACKEND: 'true' };
const databaseInputs = { DB_NAME: 'POSTGRES_DB', DB_USER: 'POSTGRES_USER', DB_PASS: 'POSTGRES_PASSWORD' };

interface Bind {
  type: string;
  source: string;
  target: string;
  read_only: boolean;
  bind?: { create_host_path?: boolean };
}

interface Service {
  build: { context: string; dockerfile: string; args?: Record<string, string> };
  environment: Record<string, string>;
  env_file?: string[];
  volumes?: Array<string | Bind>;
}

function parseCompose(source: string) {
  return (load(source) as { services: Record<string, Service> }).services;
}

function requiredInterpolation(value: string | undefined, name: string, tail = '') {
  expect(value).toEqual(expect.any(String));
  const [expression, suffix] = value!.split('}', 2);
  const start = '$' + '{' + name + ':?';
  expect(expression.startsWith(start)).toBe(true);
  expect(expression.slice(start.length).trim()).not.toBe('');
  expect(expression.slice(start.length)).toContain('--env-file .env.prod');
  expect(suffix).toBe(tail);
}

function checkCredentialMount(service: Service) {
  expect(service.environment.GOOGLE_APPLICATION_CREDENTIALS).toBe(target);
  const binds = (service.volumes ?? []).filter((volume): volume is Bind => typeof volume === 'object');
  const mount = binds.find((volume) => volume.target === target);
  expect(mount).toMatchObject({ type: 'bind', read_only: true, bind: { create_host_path: false } });
  requiredInterpolation(mount?.source, key);
}

interface Instruction {
  command: string;
  value: string;
}

function dockerStages(source: string) {
  const stages = new Map<string, Instruction[]>();
  let instructions: Instruction[] | undefined;
  for (const line of source.replace(/\\\r?\n/g, ' ').split(/\r?\n/)) {
    const parts = /^(\w+)\s+(.+)$/.exec(line.trim());
    if (!parts) continue;
    const [, command, value] = parts;
    if (command.toUpperCase() === 'FROM') {
      instructions = [];
      stages.set(/\s+AS\s+(\S+)$/i.exec(value)?.[1] ?? String(stages.size), instructions);
    } else {
      instructions?.push({ command: command.toUpperCase(), value });
    }
  }
  return stages;
}

function checkNoCredentialCopy(source: string) {
  for (const stage of dockerStages(source).values()) {
    for (const { command, value } of stage) {
      if (!['COPY', 'ADD'].includes(command)) continue;
      const payload = value.replace(/^(?:--[\w-]+=\S+\s+)*/, '');
      const paths: string[] = payload.startsWith('[') ? JSON.parse(payload) : payload.split(/\s+/);
      const credentialSources = paths.slice(0, -1).filter((path) => /(^|[/\\])credentials(?:[/\\]|$)/i.test(path));
      expect(credentialSources).toEqual([]);
    }
  }
}

function ignorePatterns(source: string) {
  return source.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
}

function isIgnored(patterns: string[], path: string) {
  let ignored = false;
  for (const pattern of patterns) {
    const glob = pattern.replace(/^!?\/?|\/$/g, '');
    const expression = glob.replace(/\*\*\/|\*\*|\*|\?|[.+^$(){}[\]|\\]/g, (part) => {
      if (part === '**/') return '(?:.*/)?';
      if (part === '**') return '.*';
      if (part === '*') return '[^/]*';
      if (part === '?') return '[^/]';
      return '\\' + part;
    });
    if (new RegExp('^' + expression + '(?:/|$)').test(path)) ignored = !pattern.startsWith('!');
  }
  return ignored;
}

const excludedDirs = new Set([
  'node_modules', 'backend', 'functions', 'dist', 'build', 'coverage', 'test-results',
  'playwright-report', 'docs', 'e2e', 'scripts', '__tests__', 'stories',
]);

function appEnvNames(directory = root, names = new Set<string>(), required = new Set<string>()) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || excludedDirs.has(entry.name)) continue;
    const file = join(directory, entry.name);
    if (entry.isDirectory()) {
      appEnvNames(file, names, required);
      continue;
    }
    if (!entry.isFile() || !/\.(tsx?|[mc]?jsx?)$/.test(entry.name)
      || /(?:\.test|\.spec|\.d)\.[^.]+$/.test(entry.name)) continue;
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (ts.isPropertyAccessExpression(node) && node.expression.getText(source) === 'import.meta.env'
        && node.name.text.startsWith('VITE_')) {
        names.add(node.name.text);
      }
      if (ts.isCallExpression(node) && node.expression.getText(source) === 'requireEnv') {
        const argument = node.arguments[0];
        if (argument && ts.isStringLiteral(argument) && argument.text.startsWith('VITE_')) {
          names.add(argument.text);
          required.add(argument.text);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { names, required };
}

function checkFrontendMapping(
  dockerfile: string, buildArgs: Record<string, string>, names: Set<string>, required: Set<string>,
) {
  const build = dockerStages(dockerfile).get('build') ?? [];
  const args = new Map(build.filter(({ command }) => command === 'ARG').map(({ value }) => {
    const [name, defaultValue] = value.split('=', 2);
    return [name, defaultValue] as const;
  }));
  const env = new Map(build.filter(({ command }) => command === 'ENV').map(({ value }) => {
    const [name, mapped] = value.split('=', 2);
    return [name, mapped] as const;
  }));
  const buildInstruction = build.findIndex(({ command, value }) => command === 'RUN' && value === 'npm run build');
  expect(buildInstruction).toBeGreaterThan(-1);
  for (const name of names) {
    expect(args.has(name), name).toBe(true);
    expect(env.get(name), name).toBe('$' + name);
    for (const command of ['ARG', 'ENV']) {
      const index = build.findIndex((item) =>
        item.command === command && item.value.split('=', 1)[0] === name);
      expect(index, name).toBeLessThan(buildInstruction);
    }
    if (Object.hasOwn(literalFrontend, name)) {
      const value = literalFrontend[name as keyof typeof literalFrontend];
      expect(args.get(name), name).toBe(value);
      expect(buildArgs[name], name).toBe(value);
    } else if (required.has(name)) {
      requiredInterpolation(buildArgs[name], name);
    } else {
      const expression = '$' + '{' + name;
      const supported = name === 'VITE_SCHOOL_STRICT'
        ? [expression + ':-${UNIFLOW_SCHOOL_STRICT:-}}']
        : [expression + '}', expression + ':-}'];
      expect(supported, name).toContain(buildArgs[name]);
    }
  }
}

interface NginxDirective {
  name: string;
  children?: NginxDirective[];
}

function parseNginx(source: string): NginxDirective[] {
  const matches: string[] = source.match(/#[^\r\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[{};]|[^\s{};#]+/g) ?? [];
  const tokens = matches.filter((token) => !token.startsWith('#'));
  let cursor = 0;
  function block(nested: boolean) {
    const directives: NginxDirective[] = [];
    let name: string[] = [];
    while (cursor < tokens.length) {
      const token = tokens[cursor++];
      if (token === '}') {
        if (!nested || name.length) throw new Error('Unexpected nginx closing brace');
        return directives;
      }
      if (token === '{' || token === ';') {
        if (!name.length) throw new Error('Missing nginx directive');
        const directive: NginxDirective = { name: name.join(' ') };
        if (token === '{') directive.children = block(true);
        directives.push(directive);
        name = [];
      } else {
        name.push(token);
      }
    }
    if (nested || name.length) throw new Error('Unfinished nginx directive or block');
    return directives;
  }
  return block(false);
}

function checkNginx(source: string, port: '80' | '443 ssl') {
  const http = parseNginx(source).find((entry) => entry.name === 'server'
    && entry.children?.some((child) => child.name === 'listen ' + port));
  expect(http?.children?.filter(({ name }) => name.startsWith('client_max_body_size ')))
    .toEqual([{ name: 'client_max_body_size 12M' }]);
  const api = http?.children?.find((entry) => entry.name === 'location /api/');
  expect(api?.children?.filter(({ name }) => name.startsWith('proxy_read_timeout ')))
    .toEqual([{ name: 'proxy_read_timeout 120s' }]);
}

describe('WP5 image and deployment configuration', () => {
  const compose = parseCompose(read('docker-compose.yml'));

  it('excludes the documented secret locations from both build contexts and explicit copies', () => {
    expect(compose.backend.build.context).toBe('./backend');
    expect(compose.frontend.build.context).toBe('.');
    const backendIgnore = ignorePatterns(read('backend/.dockerignore'));
    expect(backendIgnore).toEqual(expect.arrayContaining(['credentials/', '.env', '.env.*', '.env*', '**/.env*']));
    const frontendIgnore = ignorePatterns(read('.dockerignore'));
    expect(frontendIgnore).toEqual(expect.arrayContaining([
      'backend/credentials/', '.env', '.env.*', '**/.env', '**/.env.*', 'backend/', 'functions/',
    ]));
    for (const path of ['credentials/synthetic.json', '.env', '.env.production', 'nested/.env.production']) {
      expect(isIgnored(backendIgnore, path), path).toBe(true);
    }
    for (const path of ['backend/credentials/synthetic.json', 'backend/.env', 'backend/.env.production',
      'functions/.env.local', 'nested/.env', 'nested/.env.production']) {
      expect(isIgnored(frontendIgnore, path), path).toBe(true);
    }
    expect(isIgnored(['**/.env.*', '!nested/.env.production'], 'nested/.env.production')).toBe(false);
    for (const file of ['backend/Dockerfile', 'Dockerfile']) checkNoCredentialCopy(read(file));
    expect(() => checkNoCredentialCopy('FROM base\n# COPY ignored source\nRUN true')).not.toThrow();
    expect(() => checkNoCredentialCopy('FROM base\nCOPY ["credentials/", "/app/key/"]')).toThrow();
  });

  it('binds the key read-only without creating a missing host path on all three production services', () => {
    for (const name of servicesUsingKey) checkCredentialMount(compose[name]);
    expect(JSON.stringify(compose)).not.toContain('/app/credentials/');
    const invalid = {
      ...compose.backend,
      volumes: [{ type: 'bind', source: '$' + '{' + key + '}', target, read_only: true, bind: { create_host_path: false } }],
    };
    expect(() => checkCredentialMount(invalid)).toThrow();
  });

  it('loads production runtime env from env_file and keeps guarded DB aliases and the host transformation', () => {
    for (const name of servicesUsingKey) {
      const service = compose[name];
      expect(service.env_file).toContain('.env.prod');
      for (const [variable, value] of Object.entries(service.environment)) {
        const selfMapping = '$' + '{' + variable;
        expect(typeof value === 'string' && (value.startsWith(selfMapping + '}') || value.startsWith(selfMapping + ':-')))
          .toBe(false);
      }
      for (const [alias, input] of Object.entries(databaseInputs)) requiredInterpolation(service.environment[alias], input);
      expect(service.environment).toMatchObject({
        ENVIRONMENT: 'production', DB_HOST: 'db', DB_PORT: '5432',
        CELERY_BROKER_URL: 'redis://redis:6379/0', CELERY_RESULT_BACKEND: 'redis://redis:6379/1',
      });
    }
    expect(compose.backend.environment).toMatchObject({
      DJANGO_DEBUG: 'false', ALLOW_PROD_RESET: 'false',
    });
    requiredInterpolation(compose.backend.environment.FRONTEND_BASE_URL, 'FRONTEND_BASE_URL');
    for (const input of Object.values(databaseInputs)) requiredInterpolation(compose.db.environment[input], input);
    const internalHosts = ',localhost,127.0.0.1,backend';
    requiredInterpolation(compose.backend.environment.DJANGO_ALLOWED_HOSTS, 'DJANGO_ALLOWED_HOSTS', internalHosts);
    expect(() => requiredInterpolation('$' + '{DJANGO_ALLOWED_HOSTS}' + internalHosts, 'DJANGO_ALLOWED_HOSTS', internalHosts))
      .toThrow();
  });

  it('keeps the documented development Compose independent of the production credential guard', () => {
    const dev = parseCompose(read('docker-compose.dev.yml'));
    expect(JSON.stringify(dev)).not.toContain(key);
    expect(dev.backend.environment.GOOGLE_APPLICATION_CREDENTIALS).toBe('$' + '{GOOGLE_APPLICATION_CREDENTIALS:-}');
    expect(dev.backend.build).toMatchObject({ context: './backend', dockerfile: 'Dockerfile' });
    expect(dev.backend.volumes).toContain('./backend:/app');
    expect(dev.frontend.build).toBeUndefined();
  });

  it('maps all active frontend names in the build stage and documents them as public input', () => {
    const { names, required } = appEnvNames();
    expect(names.size).toBe(22);
    expect(names.has('VITE_PAYSTACK_PUBLIC_KEY')).toBe(false);
    expect(required.size).toBe(6);
    checkFrontendMapping(read('Dockerfile'), compose.frontend.build.args ?? {}, names, required);
    const schoolNames = new Set(['NAME','SHORT_NAME','DISPLAY_NAME','SIGNOFF_NAME','FOOTER_NAME','SUBTITLE',
      'ADDRESS','CONTACT','WEBSITE','EMAIL','HEAD','ACCOUNT_EMAIL_DOMAIN','STRICT'].map(key=>'VITE_SCHOOL_'+key));
    checkFrontendMapping(read('Dockerfile'), compose.frontend.build.args ?? {}, schoolNames, new Set());
    const sample = new Set([...read('.env.prod.example').matchAll(/^([A-Z_]+)=/gm)].map((match) => match[1]));
    for (const name of new Set([...names,...schoolNames])) {
      if (!Object.hasOwn(literalFrontend, name)) expect(sample.has(name), name).toBe(true);
    }
  });

  it('rejects wrong, empty, literal, commented and final-stage mappings on synthetic input', () => {
    const name = 'VITE_EXAMPLE';
    const arg = '$' + '{VITE_EXAMPLE}';
    const correct = 'FROM node AS build\nARG VITE_EXAMPLE\nENV VITE_EXAMPLE=$VITE_EXAMPLE\nRUN npm run build\n';
    const validate = (source: string, value: string) =>
      checkFrontendMapping(source, { [name]: value }, new Set([name]), new Set());
    expect(() => validate(correct, arg)).not.toThrow();
    expect(() => validate(correct.replace('=$VITE_EXAMPLE', '=$VITE_OTHER'), arg)).toThrow();
    expect(() => validate(correct, '$' + '{VITE_OTHER}')).toThrow();
    expect(() => validate(correct, '')).toThrow();
    expect(() => validate(correct, 'hard-coded')).toThrow();
    expect(() => validate(correct.replace('ENV ', '# ENV '), arg)).toThrow();
    expect(() => validate(correct.replace('ENV VITE_EXAMPLE=$VITE_EXAMPLE\n', '')
      + 'FROM nginx\nENV VITE_EXAMPLE=$VITE_EXAMPLE\n', arg)).toThrow();
  });

  it('sets body size in each serving nginx block and timeout in its API location', () => {
    checkNginx(read('nginx.conf'), '80');
    const tlsTemplate = read('nginx.conf.production.template');
    // Restrict substitution to the deployment domain; nginx variables stay literal.
    const tls = tlsTemplate.replaceAll('${UNIFLOW_DOMAIN}', 'school.example');
    expect(tls).toContain('$host');
    expect(tls).toContain('$request_uri');
    expect(tls).not.toContain('${UNIFLOW_DOMAIN}');
    checkNginx(tls, '443 ssl');
    const fixture = 'server { listen 443 ssl; client_max_body_size 12M; location /api/ { proxy_read_timeout 120s; } }';
    expect(() => checkNginx(fixture, '443 ssl')).not.toThrow();
    expect(() => checkNginx(fixture.replace('location /api/', 'location /'), '443 ssl')).toThrow();
    expect(() => checkNginx(fixture.replace('client_max_body_size 12M;', '# client_max_body_size 12M;\n'), '443 ssl')).toThrow();
    expect(() => checkNginx('server { listen 80; client_max_body_size 12M; }\n'
      + fixture.replace('client_max_body_size 12M;', ''), '443 ssl')).toThrow();
  });
});
