import { describe, expect, it } from 'vitest';
import { CLI_INSTALL } from '../arenaSample';
import { cliCommands, cliMoment, codeParts, detectOs, nextPair, readOs, readPair, stepStates } from '../cliLogic';

describe('cliLogic', () => {
  it('picks the computer from the user agent', () => {
    expect(detectOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('win');
    expect(detectOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('mac');
    expect(detectOs('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux');
    expect(detectOs('')).toBe('mac');
  });

  it('reads only known switches', () => {
    expect(readOs('linux')).toBe('linux');
    expect(readOs('beos')).toBeNull();
    expect(readPair('paired')).toBe('paired');
    expect(readPair('nope')).toBeNull();
  });

  it('moves the pairing: login, then a answer, and nothing after', () => {
    expect(nextPair('wait', 'login')).toBe('code');
    expect(nextPair('code', 'confirm')).toBe('paired');
    expect(nextPair('code', 'deny')).toBe('denied');
    expect(nextPair('code', 'expire')).toBe('expired');
    expect(nextPair('wait', 'confirm')).toBe('wait');
    expect(nextPair('paired', 'deny')).toBe('paired');
    expect(nextPair('paired', 'login')).toBe('paired');
    expect(nextPair('denied', 'login')).toBe('code');
    expect(nextPair('expired', 'login')).toBe('code');
    expect(nextPair('denied', 'expire')).toBe('denied');
  });

  it('splits the code into two groups of four', () => {
    expect(codeParts('WQ7K-4M2P')).toEqual({ left: ['W', 'Q', '7', 'K'], right: ['4', 'M', '2', 'P'] });
  });

  it('lights step four only once paired', () => {
    expect(stepStates('code')).toEqual(['todo', 'todo', 'now', 'todo']);
    expect(stepStates('paired')).toEqual(['todo', 'todo', 'done', 'now']);
  });

  it('copies the command for each step', () => {
    const c = cliCommands('win');
    expect(c.install).toBe(CLI_INSTALL.os.win.command);
    expect(c.login).toBe('whiparc arena login');
    expect(c.play).toBe(`whiparc arena play ${CLI_INSTALL.exampleCase}`);
  });

  it('has Arcie say the last event, else the pairing state', () => {
    expect(cliMoment(null, 'wait')).toBe('arrive');
    expect(cliMoment(null, 'code')).toBe('code');
    expect(cliMoment('copied', 'code')).toBe('copied');
    expect(cliMoment('os', 'paired')).toBe('os');
  });
});
