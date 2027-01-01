import { SubmitEvent, useEffect, useState } from 'react';
import { HardDrive, Lock, Server } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../i18n/LanguageProvider';
import { getFtpConfig, saveFtpConfig, type StorageProtocol } from '../../services/ftpService';

const PROTOCOL_OPTIONS: Array<{
    value: StorageProtocol;
    labelKey: string;
    icon: typeof Server;
}> = [
    { value: 'ftp', labelKey: 'settings.storage.protocolFtp', icon: Server },
    { value: 'sftp', labelKey: 'settings.storage.protocolSftp', icon: Lock },
    { value: 'local', labelKey: 'settings.storage.protocolLocal', icon: HardDrive },
];

export function SettingFtp({ setup, onComplete }: Readonly<{ setup?: boolean; onComplete?: () => void }>) {
    const { t } = useI18n();
    const { refresh } = useAuth();

    // État pour la configuration stockage (FTP / SFTP / Local)
    const [protocol, setProtocol] = useState<StorageProtocol>('ftp');
    const [ftpHost, setFtpHost] = useState('');
    const [ftpPort, setFtpPort] = useState('21');
    const [ftpSecure, setFtpSecure] = useState(false);
    const [ftpAuthRequired, setFtpAuthRequired] = useState(false);
    const [ftpUsername, setFtpUsername] = useState('');
    const [ftpPassword, setFtpPassword] = useState('');
    const [hasExistingPassword, setHasExistingPassword] = useState(false);
    const [usePrivateKey, setUsePrivateKey] = useState(false);
    const [privateKey, setPrivateKey] = useState('');
    const [passphrase, setPassphrase] = useState('');
    const [hasExistingPrivateKey, setHasExistingPrivateKey] = useState(false);
    const [hasExistingPassphrase, setHasExistingPassphrase] = useState(false);
    const [ftpRootFolder, setFtpRootFolder] = useState('/');
    const [ftpStorageLimit, setFtpStorageLimit] = useState('');
    const [ftpMessage, setFtpMessage] = useState<string | null>(null);
    const [ftpError, setFtpError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        getFtpConfig()
            .then((config) => {
                if (!config) return;
                const nextProtocol: StorageProtocol = config.protocol || 'ftp';
                setProtocol(nextProtocol);
                setFtpHost(config.host || '');
                const defaultPort = nextProtocol === 'sftp' ? 22 : 21;
                setFtpPort(String(config.port || defaultPort));
                setFtpSecure(config.secure ?? false);
                setFtpAuthRequired(config.authRequired ?? false);
                setFtpUsername(config.username || '');
                setFtpPassword('');
                setHasExistingPassword(Boolean(config.hasPassword || (config.authRequired && config.username)));
                setUsePrivateKey(Boolean(config.hasPrivateKey));
                setPrivateKey('');
                setPassphrase('');
                setHasExistingPrivateKey(Boolean(config.hasPrivateKey));
                setHasExistingPassphrase(Boolean(config.hasPassphrase));
                setFtpRootFolder(config.rootFolder || '/');
                setFtpStorageLimit(
                    config.storageLimit !== null && config.storageLimit !== undefined
                        ? String(config.storageLimit)
                        : '',
                );
            })
            .catch(() => {});
    }, []);

    const handleProtocolChange = (next: StorageProtocol) => {
        setProtocol(next);
        setFtpError(null);
        setFtpMessage(null);
        if (next === 'sftp' && (!ftpPort || ftpPort === '21')) {
            setFtpPort('22');
        } else if (next === 'ftp' && (!ftpPort || ftpPort === '22')) {
            setFtpPort('21');
        }
    };

    // Tester la connexion ET enregistrer (la validation est faite côté backend)
    const handleSave = async (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        setFtpError(null);
        setFtpMessage(null);
        setIsSaving(true);
        try {
            const storageLimit = ftpStorageLimit ? Number(ftpStorageLimit) : null;

            if (protocol === 'local') {
                await saveFtpConfig({
                    protocol: 'local',
                    rootFolder: ftpRootFolder.trim(),
                    storageLimit,
                });
            } else if (protocol === 'sftp') {
                await saveFtpConfig({
                    protocol: 'sftp',
                    host: ftpHost,
                    port: Number(ftpPort) || 22,
                    authRequired: true,
                    username: ftpUsername || undefined,
                    password: usePrivateKey ? undefined : ftpPassword || undefined,
                    privateKey: usePrivateKey ? privateKey || undefined : undefined,
                    passphrase: usePrivateKey ? passphrase || undefined : undefined,
                    clearPrivateKey: !usePrivateKey,
                    rootFolder: ftpRootFolder || '/',
                    storageLimit,
                });
            } else {
                await saveFtpConfig({
                    protocol: 'ftp',
                    host: ftpHost,
                    port: Number(ftpPort) || 21,
                    secure: ftpSecure,
                    authRequired: ftpAuthRequired,
                    username: ftpUsername || undefined,
                    password: ftpPassword || undefined,
                    rootFolder: ftpRootFolder || '/',
                    storageLimit,
                });
            }

            setFtpMessage(t('settings.storage.saveSuccess'));
            if (ftpPassword) {
                setHasExistingPassword(true);
                setFtpPassword('');
            }
            if (usePrivateKey && privateKey) {
                setHasExistingPrivateKey(true);
                setPrivateKey('');
            } else if (!usePrivateKey) {
                setHasExistingPrivateKey(false);
                setHasExistingPassphrase(false);
            }
            if (usePrivateKey && passphrase) {
                setHasExistingPassphrase(true);
                setPassphrase('');
            }
            await refresh();
            onComplete?.();
        } catch (e: unknown) {
            setFtpError(e instanceof Error ? e.message : t('settings.storage.saveError'));
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <Card className="border-cyan-500/30 bg-cyan-950/15 text-white">
            <CardHeader>
                <CardTitle className="text-cyan-200">{t('settings.tabs.storage')}</CardTitle>
                <CardDescription className="text-cyan-100/70">
                    {t('settings.storage.description')}
                </CardDescription>
            </CardHeader>
            <CardContent>
                <form onSubmit={handleSave} className="space-y-4">
                    {/* Sélecteur de protocole */}
                    <div className="space-y-2">
                        <Label>{t('settings.storage.protocolLabel')}</Label>
                        <div className="grid grid-cols-3 gap-2">
                            {PROTOCOL_OPTIONS.map((opt) => {
                                const Icon = opt.icon;
                                const active = protocol === opt.value;
                                return (
                                    <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() => handleProtocolChange(opt.value)}
                                        className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors ${
                                            active
                                                ? 'border-cyan-400 bg-cyan-600/30 text-white'
                                                : 'border-white/10 bg-slate-900/70 text-white/60 hover:bg-white/5 hover:text-white'
                                        }`}
                                    >
                                        <Icon className="h-4 w-4 shrink-0" />
                                        <span className="truncate">{t(opt.labelKey)}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Champs réseau (FTP / SFTP) */}
                    {protocol !== 'local' && (
                        <>
                            <div className="space-y-2">
                                <Label htmlFor="ftp-host">{t('settings.storage.hostLabel')}</Label>
                                <Input
                                    id="ftp-host"
                                    type="text"
                                    value={ftpHost}
                                    onChange={(e) => setFtpHost(e.target.value)}
                                    className="bg-slate-900 border-white/10 text-white"
                                    placeholder="monserveur.com"
                                />
                            </div>
                            <div className="flex gap-4">
                                <div className="flex-1 space-y-2">
                                    <Label htmlFor="ftp-port">{t('settings.storage.portLabel')}</Label>
                                    <Input
                                        id="ftp-port"
                                        type="number"
                                        value={ftpPort}
                                        onChange={(e) => setFtpPort(e.target.value)}
                                        className="bg-slate-900 border-white/10 text-white"
                                        placeholder={protocol === 'sftp' ? '22' : '21'}
                                    />
                                </div>
                                {protocol === 'ftp' && (
                                    <div className="flex-1 space-y-2 flex items-center gap-2 mt-6">
                                        <input
                                            id="ftp-secure"
                                            type="checkbox"
                                            checked={ftpSecure}
                                            onChange={(e) => setFtpSecure(e.target.checked)}
                                        />
                                        <Label htmlFor="ftp-secure">{t('settings.storage.ftpsLabel')}</Label>
                                    </div>
                                )}
                            </div>
                        </>
                    )}

                    {/* Authentification FTP */}
                    {protocol === 'ftp' && (
                        <div className="space-y-4 rounded-xl border border-white/10 bg-black/10 px-4 py-3">
                            <div className="flex items-center justify-between">
                                <div>
                                    <p className="font-medium text-white">{t('settings.storage.authRequiredTitle')}</p>
                                    <p className="text-sm text-white/55">{t('settings.storage.authRequiredHelp')}</p>
                                </div>
                                <Switch checked={ftpAuthRequired} onCheckedChange={setFtpAuthRequired} />
                            </div>

                            {ftpAuthRequired ? (
                                <div className="grid gap-4 md:grid-cols-2">
                                    <div className="space-y-2">
                                        <Label htmlFor="ftp-username">{t('settings.storage.usernameLabel')}</Label>
                                        <Input
                                            id="ftp-username"
                                            type="text"
                                            value={ftpUsername}
                                            onChange={(e) => setFtpUsername(e.target.value)}
                                            className="bg-slate-900 border-white/10 text-white"
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="ftp-password">{t('settings.storage.passwordLabel')}</Label>
                                        <Input
                                            id="ftp-password"
                                            type="password"
                                            placeholder={hasExistingPassword ? '••••••••••••••••' : ''}
                                            value={ftpPassword}
                                            onChange={(e) => setFtpPassword(e.target.value)}
                                            className="bg-slate-900 border-white/10 text-white"
                                        />
                                    </div>
                                </div>
                            ) : null}
                        </div>
                    )}

                    {/* Authentification SFTP */}
                    {protocol === 'sftp' && (
                        <div className="space-y-4 rounded-xl border border-white/10 bg-black/10 px-4 py-3">
                            <div>
                                <p className="font-medium text-white">{t('settings.storage.sftpAuthTitle')}</p>
                                <p className="text-sm text-white/55">{t('settings.storage.sftpAuthHelp')}</p>
                            </div>

                            <div className="space-y-2">
                                <Label htmlFor="sftp-username">{t('settings.storage.usernameLabel')}</Label>
                                <Input
                                    id="sftp-username"
                                    type="text"
                                    value={ftpUsername}
                                    onChange={(e) => setFtpUsername(e.target.value)}
                                    className="bg-slate-900 border-white/10 text-white"
                                />
                            </div>

                            <div className="flex items-center justify-between pt-1">
                                <Label htmlFor="sftp-use-key" className="cursor-pointer">
                                    {t('settings.storage.usePrivateKeyLabel')}
                                </Label>
                                <Switch
                                    id="sftp-use-key"
                                    checked={usePrivateKey}
                                    onCheckedChange={setUsePrivateKey}
                                />
                            </div>

                            {usePrivateKey ? (
                                <div className="space-y-4">
                                    <div className="space-y-2">
                                        <Label htmlFor="sftp-private-key">{t('settings.storage.privateKeyLabel')}</Label>
                                        <textarea
                                            id="sftp-private-key"
                                            rows={4}
                                            value={privateKey}
                                            onChange={(e) => setPrivateKey(e.target.value)}
                                            placeholder={
                                                hasExistingPrivateKey
                                                    ? t('settings.storage.privateKeySavedPlaceholder')
                                                    : t('settings.storage.privateKeyPlaceholder')
                                            }
                                            className="w-full rounded-md border border-white/10 bg-slate-900 px-3 py-2 text-xs font-mono text-white placeholder:text-white/40 outline-none focus:border-cyan-500/50"
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="sftp-passphrase">{t('settings.storage.passphraseLabel')}</Label>
                                        <Input
                                            id="sftp-passphrase"
                                            type="password"
                                            placeholder={hasExistingPassphrase ? '••••••••••••••••' : ''}
                                            value={passphrase}
                                            onChange={(e) => setPassphrase(e.target.value)}
                                            className="bg-slate-900 border-white/10 text-white"
                                        />
                                    </div>
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    <Label htmlFor="sftp-password">{t('settings.storage.passwordLabel')}</Label>
                                    <Input
                                        id="sftp-password"
                                        type="password"
                                        placeholder={hasExistingPassword ? '••••••••••••••••' : ''}
                                        value={ftpPassword}
                                        onChange={(e) => setFtpPassword(e.target.value)}
                                        className="bg-slate-900 border-white/10 text-white"
                                    />
                                </div>
                            )}
                        </div>
                    )}

                    {/* Dossier racine */}
                    <div className="space-y-2">
                        <Label htmlFor="ftp-root-folder">{t('settings.storage.rootFolderLabel')}</Label>
                        <Input
                            id="ftp-root-folder"
                            type="text"
                            value={ftpRootFolder}
                            onChange={(e) => setFtpRootFolder(e.target.value)}
                            className="bg-slate-900 border-white/10 text-white"
                            placeholder={protocol === 'local' ? '/downloads' : '/'}
                        />
                        {protocol === 'local' && (
                            <p className="text-xs text-white/55">{t('settings.storage.localRootFolderHelp')}</p>
                        )}
                    </div>

                    {/* Limite de stockage */}
                    <div className="space-y-2">
                        <Label htmlFor="ftp-storage-limit">{t('settings.storage.storageLimitLabel')}</Label>
                        <Input
                            id="ftp-storage-limit"
                            type="number"
                            min="0"
                            value={ftpStorageLimit}
                            onChange={(e) => setFtpStorageLimit(e.target.value)}
                            className="bg-slate-900 border-white/10 text-white"
                            placeholder="100"
                        />
                    </div>

                    {ftpMessage && <p className="text-sm text-emerald-300">{ftpMessage}</p>}
                    {ftpError && <p className="text-sm text-red-300">{ftpError}</p>}

                    {setup ? (
                        <div className="flex items-center justify-end gap-3">
                            <Button
                                type="button"
                                disabled={isSaving}
                                className="bg-gray-600 hover:bg-gray-700 text-white"
                                onClick={onComplete}
                            >
                                {t('setup.skip')}
                            </Button>
                            <Button type="submit" disabled={isSaving} className="bg-cyan-600 hover:bg-cyan-700 text-white">
                                {isSaving ? t('settings.testing') : t('settings.testAndSave')}
                            </Button>
                        </div>
                    ) : (
                        <Button type="submit" disabled={isSaving} className="bg-cyan-600 hover:bg-cyan-700 text-white">
                            {isSaving ? t('settings.testing') : t('settings.testAndSave')}
                        </Button>
                    )}
                </form>
            </CardContent>
        </Card>
    );
}
