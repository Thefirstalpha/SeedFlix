import React from 'react';
import { Trash2 } from 'lucide-react';
import type { FtpFileInfo } from '../../services/ftpService';
import { Button } from '../ui/button';

export interface FtpDeleteModalProps {
  pendingDelete: FtpFileInfo[];
  getFileIcon: (name: string, isDir: boolean) => React.ReactNode;
  onCancel: () => void;
  onConfirm: (items: FtpFileInfo[]) => Promise<void>;
}

export function FtpDeleteModal({
  pendingDelete,
  getFileIcon,
  onCancel,
  onConfirm,
}: Readonly<FtpDeleteModalProps>) {
  const isMultiple = pendingDelete.length > 1;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-xl border border-red-500/30 bg-slate-900 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10">
          <p className="text-base font-semibold text-white">
            Supprimer {pendingDelete.length} élément{isMultiple ? 's' : ''} ?
          </p>
          <p className="text-xs text-white/40 mt-1">Cette action est irréversible.</p>
        </div>
        <ul className="max-h-40 overflow-y-auto divide-y divide-white/5 px-5 py-2">
          {pendingDelete.slice(0, 8).map((item) => (
            <li key={item.name} className="flex items-center gap-2 py-1.5 text-sm text-white/70">
              {getFileIcon(item.name, item.isDirectory)}
              <span className="truncate">{item.name}</span>
            </li>
          ))}
          {pendingDelete.length > 8 && (
            <li className="py-1.5 text-xs text-white/30 italic">
              …et {pendingDelete.length - 8} autre{pendingDelete.length - 8 > 1 ? 's' : ''}
            </li>
          )}
        </ul>
        <div className="flex justify-end gap-2 px-5 py-3 border-t border-white/10 bg-white/5">
          <Button
            size="sm"
            variant="ghost"
            onClick={onCancel}
            className="text-white/50 hover:text-white h-8"
          >
            Annuler
          </Button>
          <Button
            size="sm"
            onClick={() => void onConfirm(pendingDelete)}
            className="bg-red-600 hover:bg-red-700 text-white h-8"
          >
            <Trash2 className="w-3.5 h-3.5 mr-1.5" />
            Supprimer{isMultiple ? ` (${pendingDelete.length})` : ''}
          </Button>
        </div>
      </div>
    </div>
  );
}
