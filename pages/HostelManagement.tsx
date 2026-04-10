import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';
import type { Hostel, HRoom, RoomAllocation } from '../types';
import {
  getHostels, createHostel, updateHostel,
  getRooms, createRoom,
  getRoomAllocations, allocateRoom, checkoutRoom, transferRoom,
} from '../services/apiClient';

type Tab = 'hostels' | 'rooms' | 'allocations';

const HostelManagement: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === UserRole.ADMIN || user?.role === UserRole.HOD;

  const [tab, setTab] = useState<Tab>('hostels');
  const [hostels, setHostels] = useState<Hostel[]>([]);
  const [rooms, setRooms] = useState<HRoom[]>([]);
  const [allocations, setAllocations] = useState<RoomAllocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedHostel, setSelectedHostel] = useState<number | null>(null);

  // Form state
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({ name: '', code: '', gender: 'MIXED', capacity: 100, address: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => { loadData(); }, [tab, selectedHostel]);

  const loadData = async () => {
    setLoading(true);
    try {
      if (tab === 'hostels') {
        const h = await getHostels();
        setHostels(h as unknown as Hostel[]);
      } else if (tab === 'rooms') {
        const r = await getRooms(selectedHostel ?? undefined);
        setRooms(r as unknown as HRoom[]);
      } else {
        const a = await getRoomAllocations(selectedHostel ? { hostel: selectedHostel } : undefined);
        setAllocations(a as unknown as RoomAllocation[]);
      }
    } catch (e) { console.error(e); }
    setLoading(false);
  };

  const handleCreateHostel = async () => {
    setSaving(true);
    try {
      await createHostel(formData);
      setShowForm(false);
      setFormData({ name: '', code: '', gender: 'MIXED', capacity: 100, address: '' });
      loadData();
    } catch (e) { console.error(e); }
    setSaving(false);
  };

  const handleCheckout = async (id: number) => {
    try {
      await checkoutRoom(id);
      loadData();
    } catch (e) { console.error(e); }
  };

  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: 'hostels', label: 'Hostels', icon: 'fa-solid fa-building' },
    { key: 'rooms', label: 'Rooms', icon: 'fa-solid fa-door-open' },
    { key: 'allocations', label: 'Allocations', icon: 'fa-solid fa-bed' },
  ];

  return (
    <div className="animate-page-in">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            <i className="fa-solid fa-building mr-2 text-brand-500" />
            Hostel Management
          </h1>
          <p className="text-slate-500 text-sm mt-1">Manage hostels, rooms, and student allocations</p>
        </div>
        {isAdmin && tab === 'hostels' && (
          <button
            onClick={() => setShowForm(true)}
            className="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition-colors"
          >
            <i className="fa-solid fa-plus mr-2" />Add Hostel
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-6 bg-slate-100 dark:bg-slate-800 rounded-xl p-1">
        {tabs.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex-1 px-4 py-2.5 rounded-lg text-sm font-medium transition-all ${
              tab === t.key ? 'bg-white dark:bg-slate-700 shadow text-brand-600' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            <i className={`${t.icon} mr-2`} />{t.label}
          </button>
        ))}
      </div>

      {/* Hostel filter for rooms/allocations */}
      {(tab === 'rooms' || tab === 'allocations') && hostels.length > 0 && (
        <div className="flex gap-2 mb-4 flex-wrap">
          <button onClick={() => { setSelectedHostel(null); }} className={`px-3 py-1.5 rounded-lg text-xs font-medium ${!selectedHostel ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600'}`}>
            All
          </button>
          {hostels.map(h => (
            <button key={h.id} onClick={() => setSelectedHostel(h.id)} className={`px-3 py-1.5 rounded-lg text-xs font-medium ${selectedHostel === h.id ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600'}`}>
              {h.name}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="text-center py-12"><i className="fa-solid fa-spinner fa-spin text-2xl text-brand-500" /></div>
      ) : (
        <>
          {/* Hostels grid */}
          {tab === 'hostels' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {hostels.map(h => (
                <div key={h.id} className="ui-surface p-5 hover-lift">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-semibold text-slate-900 dark:text-white">{h.name}</h3>
                    <span className={`text-xs px-2 py-1 rounded-full font-medium ${
                      h.gender === 'MALE' ? 'bg-blue-100 text-blue-700' :
                      h.gender === 'FEMALE' ? 'bg-pink-100 text-pink-700' :
                      'bg-purple-100 text-purple-700'
                    }`}>{h.gender}</span>
                  </div>
                  <p className="text-xs text-slate-500 mb-3">{h.code} | {h.address || 'No address'}</p>
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-slate-600 dark:text-slate-400">
                      <i className="fa-solid fa-users mr-1" />{h.occupancy}/{h.capacity}
                    </span>
                    <div className="w-24 bg-slate-200 dark:bg-slate-700 rounded-full h-2">
                      <div className="bg-brand-500 h-2 rounded-full" style={{ width: `${Math.min(100, (h.occupancy / h.capacity) * 100)}%` }} />
                    </div>
                  </div>
                </div>
              ))}
              {hostels.length === 0 && <p className="text-slate-500 col-span-full text-center py-8">No hostels configured yet.</p>}
            </div>
          )}

          {/* Rooms table */}
          {tab === 'rooms' && (
            <div className="ui-surface overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700">
                    <th className="text-left p-3 font-semibold text-slate-600">Room</th>
                    <th className="text-left p-3 font-semibold text-slate-600">Hostel</th>
                    <th className="text-left p-3 font-semibold text-slate-600">Floor</th>
                    <th className="text-left p-3 font-semibold text-slate-600">Type</th>
                    <th className="text-left p-3 font-semibold text-slate-600">Occupancy</th>
                    <th className="text-left p-3 font-semibold text-slate-600">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rooms.map(r => (
                    <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800 ui-table-row">
                      <td className="p-3 font-medium">{r.roomNumber}</td>
                      <td className="p-3 text-slate-600">{r.hostelName}</td>
                      <td className="p-3">{r.floor}</td>
                      <td className="p-3">{r.roomType}</td>
                      <td className="p-3">{r.currentOccupants}/{r.capacity}</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${r.isAvailable ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                          {r.isAvailable ? 'Available' : 'Full'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rooms.length === 0 && <p className="text-slate-500 text-center py-8">No rooms found.</p>}
            </div>
          )}

          {/* Allocations table */}
          {tab === 'allocations' && (
            <div className="ui-surface overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700">
                    <th className="text-left p-3 font-semibold text-slate-600">Student</th>
                    <th className="text-left p-3 font-semibold text-slate-600">Room</th>
                    <th className="text-left p-3 font-semibold text-slate-600">Hostel</th>
                    <th className="text-left p-3 font-semibold text-slate-600">Semester</th>
                    <th className="text-left p-3 font-semibold text-slate-600">Status</th>
                    {isAdmin && <th className="text-left p-3 font-semibold text-slate-600">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {allocations.map(a => (
                    <tr key={a.id} className="border-b border-slate-100 dark:border-slate-800 ui-table-row">
                      <td className="p-3">
                        <div className="font-medium">{a.studentName}</div>
                        <div className="text-xs text-slate-500">{a.studentId}</div>
                      </td>
                      <td className="p-3">{a.roomNumber}</td>
                      <td className="p-3">{a.hostelName}</td>
                      <td className="p-3">{a.semesterId}</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                          a.status === 'ACTIVE' ? 'bg-green-100 text-green-700' :
                          a.status === 'CHECKED_OUT' ? 'bg-slate-100 text-slate-600' :
                          'bg-amber-100 text-amber-700'
                        }`}>{a.status}</span>
                      </td>
                      {isAdmin && (
                        <td className="p-3">
                          {a.status === 'ACTIVE' && (
                            <button onClick={() => handleCheckout(a.id)} className="text-xs text-red-600 hover:underline">
                              Check Out
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              {allocations.length === 0 && <p className="text-slate-500 text-center py-8">No allocations found.</p>}
            </div>
          )}
        </>
      )}

      {/* Create Hostel Modal */}
      {showForm && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowForm(false)} />
          <div className="relative bg-white dark:bg-slate-800 rounded-xl shadow-2xl p-6 max-w-md w-full mx-4 animate-zoom-in">
            <h3 className="text-lg font-semibold mb-4">Add Hostel</h3>
            <div className="space-y-3">
              <input className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-sm" placeholder="Name" value={formData.name} onChange={e => setFormData(p => ({...p, name: e.target.value}))} />
              <input className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-sm" placeholder="Code (e.g. H001)" value={formData.code} onChange={e => setFormData(p => ({...p, code: e.target.value}))} />
              <select className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-sm" value={formData.gender} onChange={e => setFormData(p => ({...p, gender: e.target.value}))}>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="MIXED">Mixed</option>
              </select>
              <input type="number" className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-sm" placeholder="Capacity" value={formData.capacity} onChange={e => setFormData(p => ({...p, capacity: +e.target.value}))} />
              <textarea className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-700 text-sm" placeholder="Address" value={formData.address} onChange={e => setFormData(p => ({...p, address: e.target.value}))} />
            </div>
            <div className="flex justify-end gap-3 mt-5">
              <button onClick={() => setShowForm(false)} className="px-4 py-2 text-sm bg-slate-100 dark:bg-slate-700 rounded-lg">Cancel</button>
              <button onClick={handleCreateHostel} disabled={saving || !formData.name || !formData.code} className="px-4 py-2 text-sm bg-brand-600 text-white rounded-lg disabled:opacity-50">
                {saving ? 'Creating...' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default HostelManagement;
