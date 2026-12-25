'use client';
import { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { toast } from '@/components/ui/dialogs';
import { api } from '@/lib/api';
import { aiApi } from './api';
import { Field, Select } from './parts';

/** What the last scene of a video needs: filled in once, used in every video. */
export function ShopDialog({ shop, onSaved, onClose }) {
  const [v, setV] = useState(shop || {});
  const [kits, setKits] = useState([]);
  const [busy, setBusy] = useState(false);
  const set = (k) => (x) => setV((s) => ({ ...s, [k]: x }));
  useEffect(() => { api('/api/brand').then((r) => setKits(r.kits || [])).catch(() => {}); }, []);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { onSaved(await aiApi.saveShop(v)); onClose(); } catch (err) { toast.error(err.message); setBusy(false); }
  };
  return (
    <Modal onClose={onClose}>
      <form onSubmit={save} className="aie space-y-3.5">
        <div>
          <h2 className="text-[19px] font-semibold">My shop</h2>
          <p className="mt-1 text-[13px] text-white/55">Used in the last scene of your videos. Leave out what you don&apos;t want to show.</p>
        </div>
        <Field label="Name" value={v.name} onChange={set('name')} maxLength={60} autoFocus />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone" value={v.phone} onChange={set('phone')} maxLength={40} inputMode="tel" />
          <Field label="WhatsApp" value={v.whatsapp} onChange={set('whatsapp')} maxLength={40} inputMode="tel" />
        </div>
        <Field label="Address" value={v.address} onChange={set('address')} maxLength={120} />
        <Field label="Website" value={v.website} onChange={set('website')} maxLength={80} />
        {kits.length > 0 && <Select label="Colours, font and logo from my brand kit" value={v.kitId || ''} onChange={set('kitId')} options={[['', 'None'], ...kits.map((k) => [k.id, k.name])]} />}
        <button className="aie-btn aie-main w-full" disabled={busy}>Save</button>
      </form>
    </Modal>
  );
}
