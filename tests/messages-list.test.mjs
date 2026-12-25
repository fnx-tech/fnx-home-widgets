import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const list = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'rulebook', 'messages.json'), 'utf8'));
const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
const byName = (name) => list.messages.find((message) => message.name === name);

describe('message list', () => {
  it('gives each message a direction and an English and Arabic description for it and each field', () => {
    for (const message of list.messages) {
      expect(['frame-to-widget', 'widget-to-frame']).toContain(message.direction);
      expect(message.type).toMatch(/^fnx:[a-z]+$/);
      expect(hasText(message.description.en)).toBe(true);
      expect(hasText(message.description.ar)).toBe(true);
      for (const field of message.fields) {
        expect(hasText(field.name)).toBe(true);
        expect(hasText(field.type)).toBe(true);
        expect(hasText(field.description.en), `${message.name}.${field.name} en`).toBe(true);
        expect(hasText(field.description.ar), `${message.name}.${field.name} ar`).toBe(true);
      }
    }
  });

  it('has the messages the design names, in the right direction', () => {
    for (const name of ['settings', 'size', 'language', 'theme']) expect(byName(name).direction).toBe('frame-to-widget');
    expect(byName('save').direction).toBe('widget-to-frame');
    expect(byName('ready').direction).toBe('widget-to-frame');
    const types = list.messages.map((message) => message.type);
    expect(new Set(types).size).toBe(types.length);
  });

  it('carries the fields of each message', () => {
    const names = (name) => byName(name).fields.map((field) => field.name);
    expect(names('settings')).toEqual(['settings']);
    expect(names('size')).toEqual(['size', 'w', 'h']);
    expect(names('language')).toEqual(['code', 'direction']);
    expect(names('theme')).toEqual(['mode', 'variables']);
    expect(names('save')).toEqual(['settings']);
  });

  it('describes every CSS variable and has a light and a dark value for each', () => {
    const names = list.cssVariables.map((variable) => variable.name);
    expect(names.length).toBeGreaterThan(0);
    for (const variable of list.cssVariables) {
      expect(variable.name).toMatch(/^--fnx-/);
      expect(hasText(variable.description.en)).toBe(true);
      expect(hasText(variable.description.ar)).toBe(true);
    }
    for (const mode of ['light', 'dark']) expect(Object.keys(list.sampleValues[mode]).sort()).toEqual([...names].sort());
  });
});
