/**
 * The problems of the code: what the syntax check of the markup finds (xml-syntax.js), what only
 * the browser's reading of the drawing finds (the outermost element, its namespace, an error the
 * check does not know), the placeholder errors of a template, and the notes on values
 * (svg-check.js). Errors keep the canvas at the last working view; notes leave it editable.
 *
 * collectCodeProblems() runs these steps:
 *   1. check the markup of the text the browser parses (as long as the code, so every place
 *      points into the code as written);
 *   2. without an error of the markup, take the browser's error of the drawing, placed at the
 *      outermost element or at the line and column the browser names;
 *   3. add the placeholder errors and the notes on values, all in the order of the code.
 */

import { checkXmlSyntax } from './xml-syntax.js?v=1';
import { checkSvgValues } from './svg-check.js?v=1';
import { getTemplateProblems, TEMPLATE_SYNTAX } from './svg-template.js?v=2';
import { getOffsetByLine, getCodePlace } from './problem-marks.js?v=1';

/** The characters a template marker is written in (template-markers.js). */
const TEMPLATE_MARKER_CHARACTER = /[\uE000-\uF8FF]/;

/**
 * Lists the problems of the code (the steps in the header).
 * @param {string} code - the code as written.
 * @param {string} text - the text the browser parses, as long as the code.
 * @param {{doc?: XMLDocument, error?: import('./export.js').ParseError}} parsed - the browser's reading of that text.
 * @returns {import('./state.js').CodeProblem[]} the errors and notes, in the order of the code.
 */
export function collectCodeProblems(code, text, parsed) {
    const syntax = checkXmlSyntax(text, { isFilledLater: hasTemplateMarker });
    const errors = syntax.problems.length ? syntax.problems : getDrawingErrors(text, parsed, syntax.elements);
    return [...errors, ...getTemplateProblems(code, TEMPLATE_SYNTAX), ...checkSvgValues(syntax.elements)]
        .sort((first, second) => first.pos - second.pos);
}

/**
 * Returns the first error of the problems with its line and column, the shape the rest of the
 * editor reads as "the code has an error".
 * @param {string} code - the code.
 * @param {import('./state.js').CodeProblem[]} problems - the problems.
 * @returns {?import('./state.js').CodeError} the first error, or null when there is none.
 */
export function getFirstError(code, problems) {
    const error = problems.find(problem => problem.kind === 'error');
    if (!error) return null;
    const place = getCodePlace(code, error.pos);
    return { ...error, line: place.line, col: place.column };
}

/**
 * Tells whether a name or namespace prefix holds a placeholder, written as a marker in the parsed text.
 * @param {string} text - the name or prefix.
 * @returns {boolean} true when it holds a marker.
 */
function hasTemplateMarker(text) {
    return TEMPLATE_MARKER_CHARACTER.test(text);
}

/**
 * Returns the browser's error of a drawing whose markup has no error (step 2): the outermost
 * element that is no <svg> or misses its namespace at that element's name, any other error at the
 * place the browser names, with the browser's text.
 * @param {string} text - the parsed text.
 * @param {{error?: import('./export.js').ParseError}} parsed - the browser's reading.
 * @param {import('./xml-syntax.js').XmlSyntaxElement[]} elements - the elements of the markup.
 * @returns {import('./state.js').CodeProblem[]} the error, or none.
 */
function getDrawingErrors(text, parsed, elements) {
    const error = parsed.error;
    if (!error) return [];
    if (!error.line) {
        const root = elements.find(element => element.parent < 0);
        return [{ pos: root ? root.nameStart : 0, end: root ? root.nameEnd : 0, kind: 'error', msg: error.msg, fix: error.fix }];
    }
    const pos = getOffsetByLine(text, error.line - 1, error.col ? error.col - 1 : null);
    return [{ pos, kind: 'error', msg: 'The browser cannot read the SVG here: ' + error.msg }];
}
