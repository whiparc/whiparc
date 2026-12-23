'use client';

import { useEffect, useState } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { ViewHead } from './AccountViewHead';
import { DeviceIcon } from './accountIcons';
import type { DeviceSession } from './arenaSample';
import { deviceRows, useDevices } from './deviceSessions';

function Row({ device, out, onAsk }: { device: DeviceSession; out: boolean; onAsk: () => void }) {
  return (
    <div className={`d-row${device.current ? ' me' : ''}${out ? ' gone' : ''}`}>
      <div className="d-ic">
        <DeviceIcon kind={device.kind} />
      </div>
      <div className="d-txt">
        <div className="nm">{device.name}</div>
        <div className="ds">
          {device.current ? <b>{device.seen}</b> : device.seen}
        </div>
      </div>
      {device.current ? (
        <span className="bdg">THIS DEVICE</span>
      ) : out ? (
        <span className="bdg off">SIGNED OUT</span>
      ) : (
        <button type="button" className="p-gh" aria-label={`Sign out ${device.name}`} onClick={onAsk}>
          SIGN OUT
        </button>
      )}
    </div>
  );
}

/** Every browser, phone and CLI signed in to the account, with a way to sign each out. */
export function AccountDevices({ onBack }: { onBack: () => void }) {
  const greyed = useDevices((s) => s.greyed);
  const removed = useDevices((s) => s.removed);
  /** A device id, or "all", while asking before signing out. */
  const [asking, setAsking] = useState<string | null>(null);
  const list = useDevices((s) => s.list);
  const token = useAuthStore((s) => s.token) ?? '';
  const { rows } = deviceRows(list, greyed, removed);
  useEffect(() => {
    if (token) void useDevices.getState().load(token);
  }, [token]);
  const others = rows.filter((d) => !d.current && !d.out);

  return (
    <>
      <ViewHead
        title="SIGNED-IN DEVICES"
        sub="Browsers, phones and the Whiparc CLI signed in to your account. Sign out any you don’t recognise."
        onBack={onBack}
      />
      <div className="p-form">
        <div className="d-list">
          {rows.map((d) =>
            asking === d.id ? (
              <div key={d.id} className="d-ask" role="group" aria-label={`Sign out ${d.name}`}>
                <div>
                  <b>SIGN OUT {d.name}?</b>It has to sign in again to play. Anything unsaved there is lost.
                </div>
                <div className="d-btns">
                  <button type="button" className="p-gh" onClick={() => setAsking(null)}>
                    KEEP IT
                  </button>
                  <button
                    type="button"
                    className="d-red"
                    onClick={() => {
                      void useDevices.getState().signOut(token, d.id);
                      setAsking(null);
                    }}
                  >
                    SIGN OUT
                  </button>
                </div>
              </div>
            ) : (
              <Row key={d.id} device={d} out={d.out} onAsk={() => setAsking(d.id)} />
            ),
          )}
        </div>
        {asking === 'all' ? (
          <div className="d-ask" role="group" aria-label="Sign out everywhere else">
            <div>
              <b>
                SIGN OUT {others.length} OTHER {others.length === 1 ? 'DEVICE' : 'DEVICES'}?
              </b>
              They will need to sign in again. This device stays signed in.
            </div>
            <div className="d-btns">
              <button type="button" className="p-gh" onClick={() => setAsking(null)}>
                CANCEL
              </button>
              <button
                type="button"
                className="d-red"
                onClick={() => {
                  void useDevices.getState().signOutOthers(token);
                  setAsking(null);
                }}
              >
                SIGN THEM OUT
              </button>
            </div>
          </div>
        ) : others.length > 0 ? (
          <button type="button" className="go" onClick={() => setAsking('all')}>
            SIGN OUT EVERYWHERE ELSE
          </button>
        ) : (
          <div className="p-ok" role="status">
            <div>
              <b>DONE</b>Every other device is signed out. This one stays signed in.
            </div>
          </div>
        )}
      </div>
    </>
  );
}
