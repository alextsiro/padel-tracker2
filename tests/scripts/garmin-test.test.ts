import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..', '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

const IMAGE = /ghcr\.io\/matco\/connectiq-tester@sha256:[0-9a-f]{64}/g;

// scripts/garmin-test.sh runs the watch app build and tests locally (#187).
// It must use the same Connect IQ image as the "Garmin watch app" CI job, so a
// local pass means the same as a green check.
describe('scripts/garmin-test.sh', () => {
  const script = read('scripts/garmin-test.sh');
  const workflow = read('.github/workflows/ci.yml');

  it('pins the same image digest as CIQ_IMAGE in ci.yml', () => {
    const inScript = script.match(IMAGE) ?? [];
    const inWorkflow = workflow.match(IMAGE) ?? [];
    expect(inScript).toHaveLength(1);
    expect(inWorkflow).toHaveLength(1);
    expect(inScript[0]).toBe(inWorkflow[0]);
    expect(script).toContain(`CIQ_IMAGE=${inWorkflow[0]}`);
    expect(workflow).toContain(`CIQ_IMAGE: ${inScript[0]}`);
  });

  it('runs garmin/ci/build-and-test.sh in the image like the CI job', () => {
    expect(workflow).toContain('"$CIQ_IMAGE" ci/build-and-test.sh /key/key.der fenix7');
    expect(script).toContain('"$CIQ_IMAGE" ci/build-and-test.sh /key/key.der "$test_device"');
    expect(script).toContain('test_device="${CIQ_TEST_DEVICE:-fenix7}"');
    expect(script).toMatch(/set -euo pipefail/);
  });

  it('keeps the developer key in a temporary directory outside the repository', () => {
    expect(script).toContain('keydir="$(mktemp -d');
    expect(script).toContain('-v "$keydir:/key:ro"');
    expect(script).toMatch(/trap cleanup EXIT/);
    expect(script).toContain('rm -rf "$keydir"');
  });

  it('is run by npm run test:garmin', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts['test:garmin']).toBe('bash scripts/garmin-test.sh');
  });

  it('writes build output only to the git-ignored garmin/bin/', () => {
    expect(read('.gitignore').split('\n')).toContain('garmin/bin/');
  });
});
