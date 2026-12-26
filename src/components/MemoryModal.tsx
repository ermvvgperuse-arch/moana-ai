import { useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Check,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { LanguageMode, MemoryCategory, MemoryItem } from '../types';
import { getCategoryLabel, validateMemoryInput } from '../utils/memory';

interface MemoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  language: LanguageMode;
  memoryEnabled: boolean;
  storageAvailable: boolean;
  storageError: string | null;
  memories: MemoryItem[];
  onToggleEnabled: () => void;
  onAddMemory: (category: MemoryCategory, label: string, value: string) => { ok: boolean; error?: string };
  onUpdateMemory: (id: string, category: MemoryCategory, label: string, value: string) => { ok: boolean; error?: string };
  onDeleteMemory: (id: string) => void;
  onClearAll: () => void;
}

const CATEGORIES: MemoryCategory[] = ['name', 'language', 'preference', 'project'];

export function MemoryModal({
  isOpen,
  onClose,
  language,
  memoryEnabled,
  storageAvailable,
  storageError,
  memories,
  onToggleEnabled,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onClearAll,
}: MemoryModalProps) {
  const isHi = language === 'hi';

  const [newCategory, setNewCategory] = useState<MemoryCategory>('preference');
  const [newLabel, setNewLabel] = useState('');
  const [newValue, setNewValue] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCategory, setEditCategory] = useState<MemoryCategory>('preference');
  const [editLabel, setEditLabel] = useState('');
  const [editValue, setEditValue] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [confirmClearAll, setConfirmClearAll] = useState(false);

  if (!isOpen) return null;

  const handleAdd = () => {
    setFormError(null);
    const check = validateMemoryInput(newValue, isHi);
    if (!check.ok) {
      setFormError(check.error || 'Invalid memory value.');
      return;
    }
    const label = newLabel.trim() || getCategoryLabel(newCategory, isHi);
    const res = onAddMemory(newCategory, label, newValue.trim());
    if (!res.ok) {
      setFormError(res.error || 'Could not save memory.');
      return;
    }
    setNewLabel('');
    setNewValue('');
  };

  const startEdit = (item: MemoryItem) => {
    setEditingId(item.id);
    setEditCategory(item.category);
    setEditLabel(item.label);
    setEditValue(item.value);
    setEditError(null);
  };

  const saveEdit = (id: string) => {
    setEditError(null);
    const check = validateMemoryInput(editValue, isHi);
    if (!check.ok) {
      setEditError(check.error || 'Invalid memory value.');
      return;
    }
    const label = editLabel.trim() || getCategoryLabel(editCategory, isHi);
    const res = onUpdateMemory(id, editCategory, label, editValue.trim());
    if (!res.ok) {
      setEditError(res.error || 'Could not update memory.');
      return;
    }
    setEditingId(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[1px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isHi ? 'MOANA मेमोरी सेटिंग्स' : 'MOANA Memory settings'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex flex-col w-full sm:max-w-xl max-h-[90dvh] rounded-t-2xl sm:rounded-2xl border border-[#DCE5E9] dark:border-[#243842] bg-[#F4F7F8] dark:bg-[#0E181D] overflow-hidden shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-4 border-b border-[#DCE5E9] dark:border-[#1D2F38] bg-white dark:bg-[#111E24] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Brain className="w-5 h-5 text-[#0E6B78] dark:text-[#6EC6D2] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-[#0F222B] dark:text-[#EDF4F7] truncate">
                {isHi ? 'लॉन्ग-टर्म मेमोरी' : 'Long-Term Memory'}
              </h2>
              <p className="text-[11px] text-[#5D7580] dark:text-[#829BA6] truncate">
                {isHi
                  ? 'केवल आपके इस डिवाइस पर निजी रूप से सहेजी जाती है'
                  : 'Stored privately on this device only'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isHi ? 'बंद करें' : 'Close'}
            className="rounded-lg p-2 text-[#4A626D] hover:bg-[#E7EEF1] dark:text-[#9BB2BC] dark:hover:bg-[#1C2F38] cursor-pointer shrink-0 min-w-[40px] min-h-[40px] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {/* Storage warning */}
          {(!storageAvailable || storageError) && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#F3C2BF] dark:border-[#5C2A28] bg-[#FEF3F2] dark:bg-[#2A1616] px-3 py-2.5 text-xs text-[#912018] dark:text-[#FDA29B]"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">
                {storageError ||
                  (isHi
                    ? 'इस ब्राउज़र में मेमोरी स्टोरेज उपलब्ध नहीं है। जानकारी स्थायी रूप से सहेजी नहीं जा सकती।'
                    : 'Browser memory storage is unavailable. Information cannot be saved persistently.')}
              </span>
            </div>
          )}

          {/* ON / OFF Switch */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#DCE5E9] dark:border-[#243842] bg-white dark:bg-[#111E24] px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#0F222B] dark:text-[#EDF4F7]">
                {isHi ? 'मेमोरी का उपयोग करें' : 'Enable Memory'}
              </p>
              <p className="text-xs text-[#5D7580] dark:text-[#829BA6] leading-snug mt-0.5">
                {isHi
                  ? 'मोआना भविष्य के उत्तर व्यक्तिगत बनाने के लिए सहेजी गई पसंद का उपयोग करेगी।'
                  : 'MOANA saves details only after your permission and uses them when relevant.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={memoryEnabled}
              onClick={onToggleEnabled}
              className={`rounded-lg px-3.5 py-2 text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[38px] ${
                memoryEnabled
                  ? 'border-[#0E6B78]/40 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/50 dark:bg-[#14333B] dark:text-[#7CD0DB]'
                  : 'border-[#D4DFE3] bg-[#F4F7F8] text-[#5A717B] dark:border-[#243842] dark:bg-[#16272F] dark:text-[#86A0AC]'
              }`}
            >
              {memoryEnabled ? (isHi ? 'चालू' : 'On') : isHi ? 'बंद' : 'Off'}
            </button>
          </div>

          {/* Safety rule note */}
          <p className="text-[11px] text-[#5D7580] dark:text-[#829BA6] leading-relaxed px-1">
            {isHi
              ? 'सुरक्षा नियम: पासवर्ड, OTP, बैंक/कार्ड विवरण, आधार, पैन या API कुंजी कभी सहेजे नहीं जाते।'
              : 'Privacy rule: Passwords, OTPs, payment or bank details, government IDs, and API keys are automatically blocked and never saved.'}
          </p>

          {/* Add memory form */}
          <div className="rounded-xl border border-[#DCE5E9] dark:border-[#243842] bg-white dark:bg-[#111E24] p-3.5 space-y-2.5">
            <p className="text-xs font-semibold text-[#0F222B] dark:text-[#EDF4F7]">
              {isHi ? 'नई मेमोरी जोड़ें' : 'Add a memory'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                aria-label={isHi ? 'श्रेणी' : 'Category'}
                className="rounded-lg border border-[#CFDBE0] dark:border-[#243842] bg-[#F8FAFB] dark:bg-[#15242B] px-3 py-2 text-xs text-[#0F222B] dark:text-[#E6EEF2] min-h-[40px]"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {getCategoryLabel(cat, isHi)}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder={isHi ? 'लेबल (वैकल्पिक)' : 'Label (optional)'}
                maxLength={40}
                className="rounded-lg border border-[#CFDBE0] dark:border-[#243842] bg-[#F8FAFB] dark:bg-[#15242B] px-3 py-2 text-xs text-[#0F222B] dark:text-[#E6EEF2] placeholder:text-[#6E848E] min-h-[40px]"
              />
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newValue}
                onChange={(e) => {
                  setNewValue(e.target.value);
                  if (formError) setFormError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAdd();
                  }
                }}
                placeholder={
                  isHi
                    ? 'जैसे: मुझे सरल हिंदी उदाहरण पसंद हैं'
                    : 'e.g. Working on an Android quiz app'
                }
                maxLength={240}
                className="flex-1 rounded-lg border border-[#CFDBE0] dark:border-[#243842] bg-[#F8FAFB] dark:bg-[#15242B] px-3 py-2 text-xs text-[#0F222B] dark:text-[#E6EEF2] placeholder:text-[#6E848E] min-h-[40px]"
              />
              <button
                type="button"
                disabled={!storageAvailable}
                onClick={handleAdd}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0E6B78] hover:bg-[#0B5762] dark:bg-[#1A7F8D] dark:hover:bg-[#2291A0] px-4 py-2 text-xs font-medium text-white cursor-pointer whitespace-nowrap disabled:opacity-50 min-h-[40px]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isHi ? 'सहेजें' : 'Save'}</span>
              </button>
            </div>
            {formError && (
              <p className="text-xs text-[#B42318] dark:text-[#FDA29B]">
                {formError}
              </p>
            )}
          </div>

          {/* Saved memories list */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 px-1">
              <p className="text-xs font-medium text-[#4A626D] dark:text-[#9BB2BC] tabular-nums">
                {isHi
                  ? `सहेजी गई यादें · ${memories.length}`
                  : `Saved memories · ${memories.length}`}
              </p>

              {memories.length > 0 &&
                (confirmClearAll ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onClearAll();
                        setConfirmClearAll(false);
                      }}
                      className="rounded-md bg-[#B42318] text-white px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                    >
                      {isHi ? 'सब हटाएँ' : 'Confirm clear'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="rounded-md border border-[#CFDBE0] dark:border-[#243842] bg-white dark:bg-[#14232A] px-2 py-1 text-[11px] text-[#3D5560] dark:text-[#A8BEC7] cursor-pointer"
                    >
                      {isHi ? 'रद्द' : 'Cancel'}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="text-[11px] text-[#B42318] dark:text-[#F97066] hover:underline cursor-pointer"
                  >
                    {isHi ? 'सभी हटाएँ' : 'Clear all'}
                  </button>
                ))}
            </div>

            {memories.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#CFDCE0] dark:border-[#243842] px-4 py-6 text-center text-xs text-[#627882] dark:text-[#7D97A2]">
                {isHi
                  ? 'अभी कोई मेमोरी सहेजी नहीं गई है। जब आप कोई नाम, भाषा पसंद या प्रोजेक्ट बताएँगे तो मोआना पहले आपकी अनुमति पूछेगी।'
                  : 'No memories saved yet. When you share a name, language preference, or project, MOANA will ask permission before saving it.'}
              </div>
            ) : (
              <div className="space-y-2">
                {memories.map((item) => {
                  const isEditing = editingId === item.id;

                  if (isEditing) {
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-[#0E6B78]/45 dark:border-[#38A3B0]/55 bg-white dark:bg-[#111E24] p-3 space-y-2"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <select
                            value={editCategory}
                            onChange={(e) =>
                              setEditCategory(e.target.value as MemoryCategory)
                            }
                            className="rounded-lg border border-[#CFDBE0] dark:border-[#243842] bg-[#F8FAFB] dark:bg-[#15242B] px-2.5 py-1.5 text-xs text-[#0F222B] dark:text-[#E6EEF2] min-h-[38px]"
                          >
                            {CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {getCategoryLabel(cat, isHi)}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={editLabel}
                            onChange={(e) => setEditLabel(e.target.value)}
                            maxLength={40}
                            className="rounded-lg border border-[#CFDBE0] dark:border-[#243842] bg-[#F8FAFB] dark:bg-[#15242B] px-2.5 py-1.5 text-xs text-[#0F222B] dark:text-[#E6EEF2] min-h-[38px]"
                          />
                        </div>
                        <input
                          type="text"
                          value={editValue}
                          onChange={(e) => {
                            setEditValue(e.target.value);
                            if (editError) setEditError(null);
                          }}
                          maxLength={240}
                          className="w-full rounded-lg border border-[#CFDBE0] dark:border-[#243842] bg-[#F8FAFB] dark:bg-[#15242B] px-3 py-1.5 text-xs text-[#0F222B] dark:text-[#E6EEF2] min-h-[38px]"
                        />
                        {editError && (
                          <p className="text-xs text-[#B42318] dark:text-[#FDA29B]">
                            {editError}
                          </p>
                        )}
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-lg border border-[#CFDBE0] dark:border-[#243842] px-3 py-1.5 text-xs text-[#3D5560] dark:text-[#A8BEC7] cursor-pointer min-h-[36px]"
                          >
                            {isHi ? 'रद्द करें' : 'Cancel'}
                          </button>
                          <button
                            type="button"
                            onClick={() => saveEdit(item.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0E6B78] text-white px-3 py-1.5 text-xs font-medium cursor-pointer min-h-[36px]"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{isHi ? 'अपडेट करें' : 'Update'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-2.5 rounded-xl border border-[#DCE5E9] dark:border-[#243842] bg-white dark:bg-[#111E24] px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] text-[#5D7580] dark:text-[#829BA6]">
                          <span className="font-medium text-[#0B5762] dark:text-[#7CD0DB]">
                            {getCategoryLabel(item.category, isHi)}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{item.label}</span>
                        </p>
                        <p className="mt-0.5 text-sm text-[#0F222B] dark:text-[#E6EEF2] break-words">
                          {item.value}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEdit(item)}
                          aria-label={isHi ? 'संपादित करें' : 'Edit memory'}
                          className="rounded-lg p-2 text-[#58707B] hover:text-[#0E6B78] hover:bg-[#ECF1F3] dark:text-[#8CA3AE] dark:hover:text-[#7CD0DB] dark:hover:bg-[#1C2F38] cursor-pointer min-w-[36px] min-h-[36px] flex items-center justify-center"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteMemory(item.id)}
                          aria-label={isHi ? 'हटाएँ' : 'Delete memory'}
                          className="rounded-lg p-2 text-[#58707B] hover:text-[#B42318] hover:bg-[#FEE4E2]/70 dark:text-[#8CA3AE] dark:hover:text-[#F97066] dark:hover:bg-[#3A1E1E] cursor-pointer min-w-[36px] min-h-[36px] flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
