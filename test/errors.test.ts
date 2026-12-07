import { describe, it, expect } from 'vitest';
import { plainError } from '../src/data/errors';

describe('plainError', () => {
  it('names a dropped connection', () => {
    expect(plainError(new TypeError('Failed to fetch'), false)).toBe('no connection');
    expect(plainError(new TypeError('Load failed'), true)).toBe('could not reach the server');
    expect(plainError(new TypeError('NetworkError when attempting to fetch resource.'), true)).toBe('could not reach the server');
  });
  it('explains an HTML page sent in place of JSON', () => {
    expect(plainError(new SyntaxError('Unexpected token \'<\', "<!doctype "... is not valid JSON'))).toMatch(/could not read/);
  });
  it('keeps the HTTP status and what was being loaded', () => {
    expect(plainError(new Error('TFR list HTTP 404'))).toBe('TFR list: file not found on the server (HTTP 404)');
    expect(plainError(new Error('HTTP 503 from api.weather.gov'))).toBe('api.weather.gov: the server had a problem (HTTP 503)');
    expect(plainError(new Error('Airspace class: HTTP 429'))).toBe('Airspace class: too many requests, try again in a minute (HTTP 429)');
  });
  it('passes other messages through', () => {
    expect(plainError(new Error('METAR/TAF file is empty'))).toBe('METAR/TAF file is empty');
  });
});
