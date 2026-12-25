import { describe, expect, it } from 'vitest';
import { iconProblem } from '../checker/icon.mjs';

const bytes = (text) => new TextEncoder().encode(text);
const svg = (inner, attributes = '') => bytes(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"${attributes}>${inner}</svg>`);

describe('icon.svg check', () => {
  it('a plain picture passes, including a local reference and a gradient', () => {
    expect(iconProblem(svg('<title>Clock</title><circle cx="12" cy="12" r="10"/>'))).toBeNull();
    expect(
      iconProblem(
        bytes(
          '<?xml version="1.0"?>\n<!-- made by hand -->\n<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"/></defs><use href="#a"/><rect fill="url(#g)"/></svg>',
        ),
      ),
    ).toBeNull();
  });

  it.each([
    ['a script element', svg('<script>alert(1)</script>'), '<script>'],
    ['a script element with a namespace prefix', svg('<h:script xmlns:h="http://www.w3.org/1999/xhtml">alert(1)</h:script>'), '<script>'],
    ['a foreignObject with a namespace prefix', svg('<x:foreignObject><div/></x:foreignObject>'), '<foreignObject>'],
    ['an iframe with a namespace prefix', svg('<h:iframe xmlns:h="http://www.w3.org/1999/xhtml"/>'), '<iframe>'],
    ['a foreignObject', svg('<foreignObject><div/></foreignObject>'), '<foreignObject>'],
    ['an event attribute', svg('<circle onload="x()"/>'), 'onload'],
    ['an event attribute written next to a quote', svg('<circle fill="red"onclick="x()"/>'), 'onclick'],
    ['a javascript link', svg('<a href="javascript:alert(1)"><circle/></a>'), 'javascript:'],
    ['a javascript link hidden by character references', svg('<a href="&#106;avascript&colon;alert(1)"><circle/></a>'), 'javascript:'],
    ['an outside link', svg('<use href="https://evil.example/x.svg#a"/>'), 'https://evil.example/x.svg#a'],
    ['an xlink outside link', svg('<use xlink:href="//evil.example/x.svg#a"/>'), '//evil.example/x.svg#a'],
    ['a data link', svg('<image href="data:image/png;base64,AAAA"/>'), 'data:image/png;base64,AAAA'],
    ['an outside url()', svg('<rect style="fill:url(https://evil.example/a)"/>'), 'https://evil.example/a'],
    ['an @import', svg('<style>@import "https://evil.example/a.css";</style>'), '@import'],
    ['a doctype with an entity', bytes('<!DOCTYPE svg [<!ENTITY a "b">]><svg xmlns="http://www.w3.org/2000/svg">&a;</svg>'), '<!DOCTYPE>'],
  ])('refuses %s', (_name, input, part) => {
    expect(iconProblem(input)).toEqual({ code: 'icon-active-content', detail: { part } });
  });

  it('refuses a file that is not an SVG and one over the size cap', () => {
    expect(iconProblem(bytes('<html></html>'))?.code).toBe('icon-not-svg');
    expect(iconProblem(bytes('PNG'))?.code).toBe('icon-not-svg');
    expect(iconProblem(bytes(`<svg>${' '.repeat(50001)}</svg>`))).toMatchObject({ code: 'icon-too-big', detail: { limit: 50000 } });
  });
});
