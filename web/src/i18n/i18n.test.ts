import { describe, expect, it } from 'vitest';
import en from './en.json';
import italian from './it.json';

type Tree = { readonly [key: string]: string | Tree };

const flat = (tree: Tree, path = ''): [string, string][] =>
  Object.entries(tree).flatMap(([key, value]) => (typeof value === 'string' ? [[path + key, value]] : flat(value, `${path}${key}.`)));
const placeholders = (text: string) => [...new Set(text.match(/\{\{.*?\}\}|<\/?\w+ ?\/?>/g))].sort();

describe('translations', () => {
  it('say everything in both languages, with the same values and tags inside', () => {
    const shape = (tree: Tree) => Object.fromEntries(flat(tree).map(([key, text]) => [key, placeholders(text)]));
    expect(shape(italian)).toEqual(shape(en));
    expect(flat(italian).filter(([, text]) => !text.trim())).toEqual([]);
  });

  it('use no tag that HTML closes by itself: its text would fall outside, and a button come out empty', () => {
    expect([...flat(en), ...flat(italian)].filter(([, text]) => /<(link|input|img|area|base|col|embed|hr|meta|source|track|wbr)>/.test(text))).toEqual([]);
  });
});
