import { describe, expect, it } from 'vitest';

import { parseYamlSource } from './yaml-source.js';

describe('parseYamlSource', () => {
  it('locates a syntax error', () => {
    const { value, errors } = parseYamlSource(
      'a.yml',
      'name: ok\nbody: [unclosed\n',
    );
    expect(value).toBeUndefined();
    expect(errors).toEqual([
      expect.objectContaining({
        path: 'a.yml',
        line: 2,
        source: 'body: [unclosed',
      }),
    ]);
  });

  it('locates an alias that names no anchor', () => {
    expect(
      parseYamlSource('a.yml', 'name: ok\nlabels: *missing\n'),
    ).toMatchObject({
      value: undefined,
      errors: [
        {
          line: 2,
          column: 9,
          message: expect.stringContaining('missing'),
          source: 'labels: *missing',
        },
      ],
    });
  });

  it('passes over aliases that resolve to reach the one that does not', () => {
    expect(
      parseYamlSource('a.yml', 'a: &x 1\nb: *x\nc: *nope\n'),
    ).toMatchObject({ value: undefined, errors: [{ line: 3, column: 4 }] });
  });

  it('reports more aliases than the resource limit allows at the first alias', () => {
    const aliases = Array.from({ length: 200 }, () => '*a').join(', ');
    expect(
      parseYamlSource('a.yml', `a: &a [1]\nb: [${aliases}]\n`),
    ).toMatchObject({
      value: undefined,
      errors: [
        { line: 2, column: 5, message: expect.stringContaining('alias') },
      ],
    });
  });

  it('answers the value when the YAML parses', () => {
    expect(parseYamlSource('a.yml', 'name: ok\n')).toMatchObject({
      value: { name: 'ok' },
      errors: [],
    });
  });

  it('locates a key path, and falls back to the nearest ancestor', () => {
    const { at } = parseYamlSource('a.yml', 'name: x\nbody:\n  - type: nope\n');
    expect(at(['body', 0, 'type'], 'bad')).toEqual({
      path: 'a.yml',
      line: 3,
      column: 11,
      message: 'bad',
      source: '  - type: nope',
    });
    expect(at(['body', 0, 'attributes', 'label'], 'missing')).toMatchObject({
      line: 3,
      column: 5,
    });
    expect(at([], 'root')).toMatchObject({ line: 1, column: 1 });
  });

  it('locates a key itself when asked', () => {
    const { at } = parseYamlSource(
      'a.yml',
      'name: x\nbody:\n  - colour: red\n',
    );
    expect(at(['body', 0, 'colour'], 'unknown', 'key')).toMatchObject({
      line: 3,
      column: 5,
    });
    expect(at(['body', 0, 'shade'], 'missing', 'key')).toMatchObject({
      line: 3,
      column: 5,
    });
  });

  it('shifts lines by the offset and strips CR', () => {
    const { at } = parseYamlSource('a.md', 'name: x\r\nabout: y\r\n', 1);
    expect(at(['about'], 'm')).toMatchObject({ line: 3, source: 'about: y' });
  });

  it('places an empty document on its first line', () => {
    expect(parseYamlSource('a.yml', '', 4).at([], 'empty')).toMatchObject({
      line: 5,
      column: 1,
      source: '',
    });
  });
});
