/**
 * Notes on the values of a drawing: what the browser reads differently than written or not at
 * all, each placed at its value in the code. The elements come from the syntax check of the
 * markup (xml-syntax.js).
 *
 * checkSvgValues() runs these steps for every element in the SVG namespace (or in none):
 *   1. an element or attribute that SVG does not know;
 *   2. path data that cannot be read, marked at the first token the browser stops at;
 *   3. a length or number that is no number, a negative size, a `viewBox` without four numbers,
 *      `points` without pairs;
 *   4. a color that is no color (read by the browser's CSS parser);
 *   5. an `href` or `url(#id)` that points to an id no element has.
 * Values are read as XML reads them: character references and the predefined entities stand for
 * their characters. A value that holds a template placeholder (a marker of template-markers.js) is
 * left to the filling.
 */

import { SVGNS } from './xml.js?v=6';

/** The elements of SVG 1.1 and SVG 2. */
const SVG_ELEMENTS = new Set(('a altGlyph altGlyphDef altGlyphItem animate animateColor animateMotion animateTransform circle clipPath '
    + 'color-profile cursor defs desc discard ellipse feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix '
    + 'feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur '
    + 'feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence filter '
    + 'font font-face font-face-format font-face-name font-face-src font-face-uri foreignObject g glyph glyphRef hatch hatchpath '
    + 'hkern image line linearGradient marker mask mesh meshgradient meshpatch meshrow metadata missing-glyph mpath path pattern '
    + 'polygon polyline radialGradient rect script set solidcolor stop style svg switch symbol text textPath title tref tspan '
    + 'use view vkern').split(' '));
/** The attributes without a prefix that SVG 1.1 and SVG 2 know on some element. */
const SVG_ATTRIBUTES = new Set(('accent-height accumulate additive alignment-baseline alphabetic amplitude arabic-form ascent '
    + 'attributeName attributeType autofocus azimuth baseFrequency baseline-shift baseProfile bbox begin bias by calcMode '
    + 'cap-height class clip clip-path clip-rule clipPathUnits color color-interpolation color-interpolation-filters '
    + 'color-profile color-rendering contentScriptType contentStyleType crossorigin cursor cx cy d decoding descent '
    + 'diffuseConstant direction display divisor dominant-baseline download dur dx dy edgeMode elevation enable-background end '
    + 'exponent externalResourcesRequired fill fill-opacity fill-rule filter filterRes filterUnits flood-color flood-opacity '
    + 'focusable font font-family font-size font-size-adjust font-stretch font-style font-variant font-weight format fr from '
    + 'fx fy g1 g2 glyph-name glyph-orientation-horizontal glyph-orientation-vertical glyphRef gradientTransform gradientUnits '
    + 'hanging height horiz-adv-x horiz-origin-x horiz-origin-y href hreflang id ideographic image-rendering in in2 intercept '
    + 'isolation k k1 k2 k3 k4 kernelMatrix kernelUnitLength kerning keyPoints keySplines keyTimes lang lengthAdjust '
    + 'letter-spacing lighting-color limitingConeAngle local marker marker-end marker-mid marker-start markerHeight '
    + 'markerUnits markerWidth mask mask-type maskContentUnits maskUnits mathematical max media method min mix-blend-mode '
    + 'mode name nonce numOctaves offset opacity operator order orient orientation origin overflow overline-position '
    + 'overline-thickness paint-order panose-1 path pathLength patternContentUnits patternTransform patternUnits ping '
    + 'pointer-events points pointsAtX pointsAtY pointsAtZ preserveAlpha preserveAspectRatio primitiveUnits r radius '
    + 'referrerpolicy refX refY rel rendering-intent repeatCount repeatDur requiredExtensions requiredFeatures requiredFonts '
    + 'restart result role rotate rx ry scale seed shape-rendering side slope spacing specularConstant specularExponent '
    + 'spreadMethod startOffset stdDeviation stemh stemv stitchTiles stop-color stop-opacity strikethrough-position '
    + 'strikethrough-thickness string stroke stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin '
    + 'stroke-miterlimit stroke-opacity stroke-width style surfaceScale systemLanguage tabindex tableValues target targetX '
    + 'targetY text-anchor text-decoration text-overflow text-rendering textLength title to transform transform-box '
    + 'transform-origin type u1 u2 underline-position underline-thickness unicode unicode-bidi unicode-range units-per-em '
    + 'v-alphabetic v-hanging v-ideographic v-mathematical values vector-effect version vert-adv-y vert-origin-x '
    + 'vert-origin-y viewBox viewTarget visibility white-space width widths word-spacing writing-mode x x-height x1 x2 '
    + 'xChannelSelector xmlns y y1 y2 yChannelSelector z zoomAndPan').split(' '));
/** Attributes of every element that are no SVG names of their own: data-*, aria-*, event handlers. */
const OPEN_ATTRIBUTE = /^(data-|aria-|on[a-z]+$)/;
/** Attributes that hold one length. */
const LENGTH_ATTRIBUTES = new Set(['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2', 'fx', 'fy', 'fr',
    'stroke-width', 'stroke-dashoffset', 'markerWidth', 'markerHeight', 'startOffset', 'textLength']);
/** Elements whose x and y hold a list of lengths. */
const TEXT_ELEMENTS = new Set(['text', 'tspan', 'tref', 'altGlyph']);
/** Attributes that hold one number or a percentage. */
const NUMBER_ATTRIBUTES = new Set(['opacity', 'fill-opacity', 'stroke-opacity', 'stop-opacity', 'flood-opacity', 'stroke-miterlimit', 'pathLength']);
/** Attributes whose negative value is an error of the drawing. */
const NON_NEGATIVE_ATTRIBUTES = new Set(['width', 'height', 'r', 'rx', 'ry', 'stroke-width', 'markerWidth', 'markerHeight']);
/** Attributes that hold a color or a paint, with the CSS property that reads them. */
const COLOR_ATTRIBUTES = { fill: 'fill', stroke: 'stroke', 'stop-color': 'stop-color', 'flood-color': 'flood-color', 'lighting-color': 'lighting-color', color: 'color' };
/** Keywords that every presentation attribute takes. */
const CSS_KEYWORDS = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);
/** Keywords of sizes that may be "auto". */
const AUTO_ATTRIBUTES = new Set(['width', 'height', 'rx', 'ry']);
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const LENGTH = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?(?:px|em|ex|%|cm|mm|in|pt|pc|rem|ch|vw|vh|vmin|vmax|Q|lh|rlh)?$/;
const NUMBER_OR_PERCENTAGE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?%?$/;
const LIST_SEPARATOR = /[\s,]+/;
const FUNCTION_VALUE = /\(/;
/** The characters a template marker is written in (template-markers.js). */
const TEMPLATE_MARKER_CHARACTER = /[\uE000-\uF8FF]/;
/** The numbers each path command takes per segment. */
const PATH_ARGUMENTS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
const PATH_COMMAND = /[MmLlHhVvCcSsQqTtAaZz]/;
const ARC_FLAG_PLACES = [3, 4];
const PATH_SPACE = /[ \t\r\n\f]*/y;
const PATH_SEPARATOR = /[ \t\r\n\f]*,?[ \t\r\n\f]*/y;
const NUMBER_START = /[0-9+\-.]/;
const URL_REFERENCE = /url\(\s*(['"]?)#([^'")\s]+)\1\s*\)/g;
/** Attributes that may hold url(#id): paints, clips, masks, filters, markers and CSS. */
const URL_ATTRIBUTES = new Set(['fill', 'stroke', 'clip-path', 'mask', 'filter', 'marker', 'marker-start', 'marker-mid', 'marker-end', 'style']);
/** Elements whose fill, from, to and values describe an animation, not a paint. */
const ANIMATION_ELEMENTS = new Set(['animate', 'animateColor', 'animateMotion', 'animateTransform', 'set']);
/** A character reference or a predefined entity in a value. */
const VALUE_REFERENCE = /&(?:#x([0-9a-fA-F]+)|#([0-9]+)|(lt|gt|amp|quot|apos));/g;
const PREDEFINED_CHARACTERS = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const HREF_NAMES = new Set(['href', 'xlink:href']);
const VIEWBOX_NUMBERS = 4;
/** The most notes one check lists. */
const MAX_NOTES = 100;

/**
 * A note on a value.
 * @typedef {Object} SvgValueNote
 * @property {number} pos - the offset of its range in the code.
 * @property {number} end - the offset after its range.
 * @property {string} kind - "warn".
 * @property {string} msg - what is wrong and what to do, in English.
 */

/**
 * Lists the notes on the elements and values of a drawing (the steps in the header).
 * @param {import('./xml-syntax.js').XmlSyntaxElement[]} elements - the elements the syntax check read.
 * @returns {SvgValueNote[]} the notes, in the order of the code.
 */
export function checkSvgValues(elements) {
    const ids = collectIds(elements);
    const notes = [];
    for (const element of elements) {
        if (notes.length >= MAX_NOTES) break;
        if (element.uri !== SVGNS && element.uri !== '') continue;
        checkElementName(element, notes);
        for (const written of element.attrs) {
            if (isTemplateValue(written.value)) continue;
            const { attribute, isRead } = getReadAttribute(written);
            const attributeNotes = [];
            checkAttribute(element, attribute, attributeNotes);
            checkReferences(attribute, ids, attributeNotes);
            notes.push(...(isRead ? attributeNotes.map(note => ({ ...note, pos: written.valStart, end: written.valEnd })) : attributeNotes));
        }
    }
    return notes.sort((first, second) => first.pos - second.pos).slice(0, MAX_NOTES);
}

/**
 * Collects the ids of the drawing.
 * @param {import('./xml-syntax.js').XmlSyntaxElement[]} elements - the elements.
 * @returns {Set<string>} every id; an id that holds a placeholder makes every reference count as known.
 */
function collectIds(elements) {
    const ids = new Set();
    for (const element of elements) {
        for (const attribute of element.attrs) if (attribute.name === 'id' || attribute.name === 'xml:id') ids.add(readValue(attribute.value));
    }
    return ids;
}

/**
 * Reads a value as XML reads it: character references and the predefined entities become their characters.
 * @param {string} raw - the value as written.
 * @returns {string} the value read.
 */
function readValue(raw) {
    if (!raw.includes('&')) return raw;
    return raw.replace(VALUE_REFERENCE, (reference, hex, decimal, name) => {
        if (name) return PREDEFINED_CHARACTERS[name];
        const codePoint = hex ? parseInt(hex, 16) : parseInt(decimal, 10);
        return codePoint > 0 && codePoint <= 0x10FFFF ? String.fromCodePoint(codePoint) : reference;
    });
}

/**
 * Returns the attribute with its value as XML reads it; when the value holds references, its parts
 * are no longer at their offsets in the code, so a note covers the whole value.
 * @param {import('./xml-syntax.js').XmlSyntaxAttribute} attribute - the attribute as written.
 * @returns {{attribute: import('./xml-syntax.js').XmlSyntaxAttribute, isRead: boolean}} the attribute to check and whether its value was changed.
 */
function getReadAttribute(attribute) {
    const value = readValue(attribute.value);
    return value === attribute.value ? { attribute, isRead: false } : { attribute: { ...attribute, value }, isRead: true };
}

/**
 * Tells whether a value holds a template placeholder.
 * @param {string} value - the value as written in the text the editor checks.
 * @returns {boolean} true when it holds a marker of a template tag.
 */
function isTemplateValue(value) {
    return TEMPLATE_MARKER_CHARACTER.test(value);
}

/**
 * Adds a note.
 * @param {SvgValueNote[]} notes - the notes; changed in place.
 * @param {number} pos - the start of the range.
 * @param {number} end - the end of the range.
 * @param {string} msg - the message.
 * @returns {void}
 */
function addNote(notes, pos, end, msg) {
    notes.push({ pos, end, kind: 'warn', msg });
}

/**
 * Notes an element of the SVG namespace that SVG does not know (step 1).
 * @param {import('./xml-syntax.js').XmlSyntaxElement} element - the element.
 * @param {SvgValueNote[]} notes - the notes; changed in place.
 * @returns {void}
 */
function checkElementName(element, notes) {
    if (element.uri !== SVGNS || SVG_ELEMENTS.has(element.local)) return;
    addNote(notes, element.nameStart, element.nameEnd, `<${element.name}> is no SVG element - check its spelling`);
}

/**
 * Checks one attribute: its name, then its value by the kind of value it holds (steps 1 to 4).
 * @param {import('./xml-syntax.js').XmlSyntaxElement} element - its element.
 * @param {import('./xml-syntax.js').XmlSyntaxAttribute} attribute - the attribute.
 * @param {SvgValueNote[]} notes - the notes; changed in place.
 * @returns {void}
 */
function checkAttribute(element, attribute, notes) {
    if (attribute.prefix) return;
    const name = attribute.name;
    if (!SVG_ATTRIBUTES.has(name) && !OPEN_ATTRIBUTE.test(name)) {
        addNote(notes, attribute.nameStart, attribute.nameEnd, `${name} is no SVG attribute - check its spelling`);
        return;
    }
    const value = attribute.value.trim();
    if (!value || CSS_KEYWORDS.has(value) || FUNCTION_VALUE.test(value) && !COLOR_ATTRIBUTES[name] && name !== 'd') return;
    if (name === 'd' && element.local === 'path') checkPathData(attribute, notes);
    else if (name === 'viewBox') checkViewBox(attribute, notes);
    else if (name === 'points') checkPoints(attribute, notes);
    else if ((name === 'x' || name === 'y') && TEXT_ELEMENTS.has(element.local)) checkLengthList(attribute, notes);
    else if (LENGTH_ATTRIBUTES.has(name)) checkLength(attribute, value, notes);
    else if (NUMBER_ATTRIBUTES.has(name)) checkNumber(attribute, value, notes);
    else if (COLOR_ATTRIBUTES[name] && !ANIMATION_ELEMENTS.has(element.local)) checkColor(attribute, value, notes);
}

/**
 * Notes a length that is no length, and a negative size.
 * @param {import('./xml-syntax.js').XmlSyntaxAttribute} attribute - the attribute.
 * @param {string} value - its value without white space around it.
 * @param {SvgValueNote[]} notes - the notes; changed in place.
 * @returns {void}
 */
function checkLength(attribute, value, notes) {
    if (value === 'auto' && AUTO_ATTRIBUTES.has(attribute.name)) return;
    if (!LENGTH.test(value)) {
        addNote(notes, attribute.valStart, attribute.valEnd, `${attribute.name}="${value}" is no length - write a number, e.g. 10 or 10px`);
        return;
    }
    if (NON_NEGATIVE_ATTRIBUTES.has(attribute.name) && parseFloat(value) < 0) {
        addNote(notes, attribute.valStart, attribute.valEnd, `${attribute.name}="${value}" is negative - use 0 or more`);
    }
}

/**
 * Notes a list of lengths (x and y of text) with an entry that is no length.
 * @param {import('./xml-syntax.js').XmlSyntaxAttribute} attribute - the attribute.
 * @param {SvgValueNote[]} notes - the notes; changed in place.
 * @returns {void}
 */
function checkLengthList(attribute, notes) {
    const value = attribute.value.trim();
    if (value.split(LIST_SEPARATOR).every(part => LENGTH.test(part))) return;
    addNote(notes, attribute.valStart, attribute.valEnd, `${attribute.name}="${value}" is no length - write a number, e.g. 10 or 10px`);
}

/**
 * Notes a number (or percentage) that is no number.
 * @param {import('./xml-syntax.js').XmlSyntaxAttribute} attribute - the attribute.
 * @param {string} value - its value without white space around it.
 * @param {SvgValueNote[]} notes - the notes; changed in place.
 * @returns {void}
 */
function checkNumber(attribute, value, notes) {
    if (NUMBER_OR_PERCENTAGE.test(value)) return;
    addNote(notes, attribute.valStart, attribute.valEnd, `${attribute.name}="${value}" is no number`);
}

/**
 * Notes a color or paint the browser's CSS parser does not read; without CSS in the page
 * (outside a browser) every value counts as read.
 * @param {import('./xml-syntax.js').XmlSyntaxAttribute} attribute - the attribute.
 * @param {string} value - its value without white space around it.
 * @param {SvgValueNote[]} notes - the notes; changed in place.
 * @returns {void}
 */
function checkColor(attribute, value, notes) {
    const css = globalThis.CSS;
    if (!css || !css.supports || css.supports(COLOR_ATTRIBUTES[attribute.name], value)) return;
    addNote(notes, attribute.valStart, attribute.valEnd, `${attribute.name}="${value}" is no color - write e.g. #1a73e8, red or none`);
}

/**
 * Notes a viewBox without four numbers or with a negative width or height.
 * @param {import('./xml-syntax.js').XmlSyntaxAttribute} attribute - the attribute.
 * @param {SvgValueNote[]} notes - the notes; changed in place.
 * @returns {void}
 */
function checkViewBox(attribute, notes) {
    const parts = attribute.value.trim().split(LIST_SEPARATOR);
    if (parts.length !== VIEWBOX_NUMBERS || !parts.every(part => isWholeNumber(part))) {
        addNote(notes, attribute.valStart, attribute.valEnd, 'viewBox needs four numbers: min-x min-y width height');
        return;
    }
    if (parseFloat(parts[2]) < 0 || parseFloat(parts[3]) < 0) {
        addNote(notes, attribute.valStart, attribute.valEnd, 'viewBox has a negative width or height - the drawing is not shown');
    }
}

/**
 * Tells whether a text is one number and nothing else.
 * @param {string} text - the text.
 * @returns {boolean} true for a number.
 */
function isWholeNumber(text) {
    NUMBER.lastIndex = 0;
    const match = NUMBER.exec(text);
    return !!match && match[0].length === text.length;
}

/**
 * Notes points (polyline, polygon) that hold something else than numbers or an odd count of them.
 * @param {import('./xml-syntax.js').XmlSyntaxAttribute} attribute - the attribute.
 * @param {SvgValueNote[]} notes - the notes; changed in place.
 * @returns {void}
 */
function checkPoints(attribute, notes) {
    const value = attribute.value;
    const numbers = [];
    let at = getRunEnd(value, 0, PATH_SPACE);
    while (at < value.length) {
        NUMBER.lastIndex = at;
        const match = NUMBER.exec(value);
        if (!match) {
            const end = getTokenEnd(value, at);
            addNote(notes, attribute.valStart + at, attribute.valStart + end, `"${value.slice(at, end)}" is no number - points holds x,y pairs`);
            return;
        }
        numbers.push(match[0]);
        at = getRunEnd(value, at + match[0].length, PATH_SEPARATOR);
    }
    if (numbers.length % 2) addNote(notes, attribute.valStart, attribute.valEnd, 'points needs pairs of numbers - one number is left over');
}

/**
 * Returns the offset after a run of a sticky pattern.
 * @param {string} text - the text.
 * @param {number} at - where the run starts.
 * @param {RegExp} pattern - a sticky pattern that always matches (possibly empty).
 * @returns {number} the offset after the run.
 */
function getRunEnd(text, at, pattern) {
    pattern.lastIndex = at;
    return at + pattern.exec(text)[0].length;
}

/**
 * Returns the end of a token in path data or points: up to white space, a comma or a command.
 * @param {string} text - the text.
 * @param {number} at - where the token starts.
 * @returns {number} the offset after it, at least one character on.
 */
function getTokenEnd(text, at) {
    let end = at + 1;
    while (end < text.length && !/[\s,]/.test(text[end]) && !PATH_COMMAND.test(text[end])) end++;
    return end;
}

// --- Path data ---

/**
 * Notes path data that the browser stops reading: it draws the path up to the last complete
 * segment before the first error, which is marked (step 2).
 * @param {import('./xml-syntax.js').XmlSyntaxAttribute} attribute - the d attribute.
 * @param {SvgValueNote[]} notes - the notes; changed in place.
 * @returns {void}
 */
function checkPathData(attribute, notes) {
    const problem = findPathProblem(attribute.value);
    if (problem) addNote(notes, attribute.valStart + problem.start, attribute.valStart + problem.end, problem.msg);
}

/**
 * Finds the first place where path data cannot be read.
 * @param {string} data - the path data.
 * @returns {?{start: number, end: number, msg: string}} the place in the data and the message, null when it reads to its end.
 */
function findPathProblem(data) {
    let at = getRunEnd(data, 0, PATH_SPACE);
    if (at >= data.length || data.trim() === 'none') return null;
    if (data[at] !== 'M' && data[at] !== 'm') return { start: at, end: getTokenEnd(data, at), msg: 'The path data must start with M or m' };
    while (at < data.length) {
        if (!PATH_COMMAND.test(data[at])) {
            const end = getTokenEnd(data, at);
            return { start: at, end, msg: `"${data.slice(at, end)}" is no path command - the path stops here` };
        }
        const read = readPathSegments(data, at);
        if (read.problem) return read.problem;
        at = getRunEnd(data, read.end, PATH_SPACE);
    }
    return null;
}

/**
 * Reads a path command and its segments: one or more groups of its numbers.
 * @param {string} data - the path data.
 * @param {number} commandAt - the offset of the command letter.
 * @returns {{end: number, problem: ?{start: number, end: number, msg: string}}} where the command's
 *   numbers end, or the first problem in them.
 */
function readPathSegments(data, commandAt) {
    const command = data[commandAt];
    const count = PATH_ARGUMENTS[command.toLowerCase()];
    let at = commandAt + 1;
    if (!count) return { end: at, problem: null };
    for (;;) {
        for (let place = 0; place < count; place++) {
            at = getRunEnd(data, at, place ? PATH_SEPARATOR : PATH_SPACE);
            const end = readPathArgument(data, at, command, place);
            if (end < 0) return { end: at, problem: buildPathProblem(data, command, commandAt, at, count, place) };
            at = end;
        }
        const next = getRunEnd(data, at, PATH_SEPARATOR);
        if (!NUMBER_START.test(data[next] || '')) return { end: at, problem: null };
        at = next;
    }
}

/**
 * Reads one number of a path command; the two flags of an arc are a single 0 or 1.
 * @param {string} data - the path data.
 * @param {number} at - the offset of the number.
 * @param {string} command - the command letter.
 * @param {number} place - the number's place in the segment.
 * @returns {number} the offset after it, -1 when none stands there.
 */
function readPathArgument(data, at, command, place) {
    if (command.toLowerCase() === 'a' && ARC_FLAG_PLACES.includes(place)) return data[at] === '0' || data[at] === '1' ? at + 1 : -1;
    NUMBER.lastIndex = at;
    const match = NUMBER.exec(data);
    return match ? at + match[0].length : -1;
}

/**
 * Builds the problem where a path command's number is missing or unreadable.
 * @param {string} data - the path data.
 * @param {string} command - the command letter.
 * @param {number} commandAt - the offset of the command letter.
 * @param {number} at - the offset where the number should stand.
 * @param {number} count - the numbers the command takes per segment.
 * @param {number} place - the place of the missing number.
 * @returns {{start: number, end: number, msg: string}} the problem.
 */
function buildPathProblem(data, command, commandAt, at, count, place) {
    if (at >= data.length || PATH_COMMAND.test(data[at])) {
        return { start: commandAt, end: at > commandAt ? getTrimmedEnd(data, commandAt, at) : commandAt + 1, msg: `${command} needs ${count} ${count === 1 ? 'number' : 'numbers'} - the path stops here` };
    }
    const end = getTokenEnd(data, at);
    if (command.toLowerCase() === 'a' && ARC_FLAG_PLACES.includes(place)) return { start: at, end: at + 1, msg: `The flags of ${command} are 0 or 1 - the path stops here` };
    return { start: at, end, msg: `"${data.slice(at, end)}" is no number - the path stops here` };
}

/**
 * Returns the end of a part of a text without the white space at its end.
 * @param {string} text - the text.
 * @param {number} start - the start of the part.
 * @param {number} end - the end of the part.
 * @returns {number} the end without trailing white space, at least start + 1.
 */
function getTrimmedEnd(text, start, end) {
    let trimmed = end;
    while (trimmed > start + 1 && /\s/.test(text[trimmed - 1])) trimmed--;
    return trimmed;
}

// --- References ---

/**
 * Notes an href or url(#id) that points to an id no element has (step 5).
 * @param {import('./xml-syntax.js').XmlSyntaxAttribute} attribute - the attribute.
 * @param {Set<string>} ids - the ids of the drawing.
 * @param {SvgValueNote[]} notes - the notes; changed in place.
 * @returns {void}
 */
function checkReferences(attribute, ids, notes) {
    const value = attribute.value;
    if (HREF_NAMES.has(attribute.name) && value.startsWith('#')) {
        checkReference(attribute.valStart, value.slice(1), ids, notes);
        return;
    }
    if (!URL_ATTRIBUTES.has(attribute.name)) return;
    for (const match of value.matchAll(URL_REFERENCE)) {
        checkReference(attribute.valStart + match.index + match[0].indexOf('#'), match[2], ids, notes);
    }
}

/**
 * Notes a reference to an id that no element has.
 * @param {number} at - the offset of the "#" in the code.
 * @param {string} id - the id after it.
 * @param {Set<string>} ids - the ids of the drawing.
 * @param {SvgValueNote[]} notes - the notes; changed in place.
 * @returns {void}
 */
function checkReference(at, id, ids, notes) {
    if (!id || ids.has(id)) return;
    addNote(notes, at, at + 1 + id.length, `No element has the id "${id}" - check the name after #`);
}
