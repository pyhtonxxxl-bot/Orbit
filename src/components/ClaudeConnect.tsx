import * as Clipboard from 'expo-clipboard';
import { useEffect, useState, type ReactNode } from 'react';
import { Platform, Pressable, Text, TextInput, View, type TextStyle } from 'react-native';

import { formatTime } from '../lib/date';
import { useColors } from '../lib/theme';
import { useNow } from '../lib/useNow';
import { useSync } from '../lib/useSync';
import { fonts, themed } from '../theme';
import { PillButton } from './health/Form';
import { LinkButton } from './LinkButton';

// Im Browser zeigt Chrome sonst einen Fokusrahmen ums Eingabefeld (outlineWidth allein reicht nicht).
const NO_OUTLINE = (Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) as TextStyle;

/** `gerade eben`, `vor 5 Min.`, `vor 2 Std.`, sonst Datum und Uhrzeit. */
function ago(time: number, now: Date): string {
  const minutes = Math.round((now.getTime() - time) / 60_000);
  if (minutes < 1) return 'gerade eben';
  if (minutes < 60) return `vor ${minutes} Min.`;
  if (minutes < 24 * 60) return `vor ${Math.round(minutes / 60)} Std.`;
  const d = new Date(time);
  return `am ${d.getDate()}.${d.getMonth() + 1}. um ${formatTime(d)}`;
}

const SERVER_STEPS = [
  {
    text: 'Den Orbit-Server bei Render starten: New → Blueprint → dieses Orbit-Repo wählen. Render legt den Server „orbit-mcp“ und eine Datenbank an.',
    link: 'Render öffnen',
    url: 'https://dashboard.render.com/blueprints',
  },
  { text: 'Bei „orbit-mcp“ die Adresse oben kopieren (endet auf .onrender.com) und unter „Environment“ den Wert von ORBIT_TOKEN.' },
  { text: 'Beides hier eintragen und verbinden.' },
];

/**
 * Einstellungen für Claude als Sekretär: mit dem eigenen Orbit-Server verbinden, danach zeigen, was in Claude als
 * Connector einzutragen ist.
 */
export function ClaudeConnect({ canHover }: { canHover: boolean }) {
  const colors = useColors();
  const styles = getStyles(colors);
  const sync = useSync();
  const now = useNow();
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [problem, setProblem] = useState('');

  if (!sync.loaded) return null;

  if (!sync.connected) {
    const submit = async () => {
      setConnecting(true);
      setProblem('');
      try {
        await sync.connect(url, token);
        setToken('');
      } catch (error) {
        setProblem(error instanceof Error ? error.message : 'Verbinden fehlgeschlagen.');
      } finally {
        setConnecting(false);
      }
    };
    return (
      <View>
        {SERVER_STEPS.map((step, i) => (
          <Step key={i} n={i + 1} text={step.text}>
            {step.url && <LinkButton label={step.link!} url={step.url} canHover={canHover} />}
          </Step>
        ))}
        <Text style={[styles.label, styles.fieldLabel]}>Server-Adresse</Text>
        <TextInput
          value={url}
          onChangeText={setUrl}
          placeholder="https://orbit-mcp.onrender.com"
          placeholderTextColor={colors.inkFaint}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          aria-label="Adresse des Orbit-Servers"
          style={[styles.field, NO_OUTLINE]}
        />
        <Text style={[styles.label, styles.fieldLabel]}>Schlüssel (ORBIT_TOKEN)</Text>
        <TextInput
          value={token}
          onChangeText={setToken}
          onSubmitEditing={() => !connecting && submit()}
          placeholder="aus Render kopieren"
          placeholderTextColor={colors.inkFaint}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          aria-label="Schlüssel des Orbit-Servers"
          style={[styles.field, NO_OUTLINE]}
        />
        <View style={styles.buttons}>
          <PillButton label={connecting ? 'Verbinde …' : 'Verbinden'} disabled={connecting || !url.trim() || !token.trim()} onPress={submit} />
        </View>
        {!!problem && (
          <Text style={styles.error} role="alert">
            {problem}
          </Text>
        )}
        <Text style={[styles.small, styles.note]}>
          {connecting
            ? 'Der kostenlose Server bei Render schläft nach einer Pause und braucht dann bis zu einer Minute zum Aufwachen.'
            : 'Der Schlüssel bleibt nur auf diesem Gerät und geht nur an deinen eigenen Server.'}
        </Text>
      </View>
    );
  }

  const status = sync.busy
    ? 'Gleicht ab …'
    : sync.error
      ? 'Abgleich hat nicht geklappt.'
      : sync.lastSync
        ? `Verbunden · abgeglichen ${ago(sync.lastSync, now)}`
        : 'Verbunden';

  return (
    <View>
      <Text style={styles.status}>{status}</Text>
      {!!sync.error && (
        <Text style={[styles.error, styles.statusError]} role="alert">
          {sync.error}
        </Text>
      )}
      <Text style={[styles.small, styles.server]} numberOfLines={1}>
        Server: {sync.url.replace(/^https?:\/\//, '')}
      </Text>
      <View style={styles.buttons}>
        <PillButton label="Jetzt abgleichen" disabled={sync.busy} onPress={() => void sync.syncNow()} />
        <PillButton label="Trennen" quiet onPress={sync.disconnect} />
      </View>

      <Text style={[styles.label, styles.claudeLabel]}>In Claude hinzufügen</Text>
      <Step n={1} text="In Claude: Einstellungen → Connectors → „Custom Connector hinzufügen“.">
        <LinkButton label="Claude öffnen" url="https://claude.ai/customize/connectors" canHover={canHover} />
      </Step>
      <Step n={2} text="Name: Orbit. Als Adresse diese hier:">
        <Text style={styles.value} selectable>
          {sync.connectorUrl}
        </Text>
        <CopyButton value={sync.connectorUrl} label="Adresse kopieren" canHover={canHover} />
      </Step>
      <Step n={3} text="Anmeldung: „API key“, senden als „Authorization: Bearer“, und den Schlüssel einfügen.">
        <CopyButton value={sync.token} label="Schlüssel kopieren" canHover={canHover} />
        <Text style={styles.small}>
          Gibt es kein „API key“: „No sign-in“ wählen und unter „Request headers“ authorization mit dem Wert „Bearer “ und
          dem Schlüssel dahinter eintragen.
        </Text>
      </Step>
      <Step n={4} text="Fertig. Sag Claude zum Beispiel: „Leg mir für morgen Vokabeln lernen in Schule an“ oder „Was steht diese Woche an?“" />
      <Text style={[styles.small, styles.note]}>
        Claude kann Todos und Habits lesen, anlegen und abhaken, aber nichts löschen. Orbit gleicht nach jeder Änderung ab
        und jede Minute, solange die App offen ist. Verbindest du ein weiteres Gerät mit demselben Server, bekommt es alles
        mit.
      </Text>
    </View>
  );
}

function Step({ n, text, children }: { n: number; text: string; children?: ReactNode }) {
  const styles = getStyles(useColors());
  return (
    <View style={styles.step}>
      <Text style={styles.stepNumber}>{n}</Text>
      <View style={styles.stepBody}>
        <Text style={styles.stepText}>{text}</Text>
        {children}
      </View>
    </View>
  );
}

/** Kopiert in die Zwischenablage und sagt kurz „Kopiert“. */
function CopyButton({ value, label, canHover }: { value: string; label: string; canHover: boolean }) {
  const styles = getStyles(useColors());
  const [hovered, setHovered] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);
  const copy = () => {
    Clipboard.setStringAsync(value)
      .then(() => setCopied(true))
      .catch(() => {});
  };
  return (
    <Pressable
      onPress={copy}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      role="button"
      aria-label={label}
      style={({ pressed }) => [styles.copy, canHover && hovered && styles.copyHovered, pressed && styles.pressed]}
    >
      <Text style={styles.copyText} aria-live="polite">
        {copied ? 'Kopiert ✓' : label}
      </Text>
    </Pressable>
  );
}

const getStyles = themed((colors) => ({
  label: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.inkMuted,
  },
  fieldLabel: {
    marginTop: 16,
    marginBottom: 6,
  },
  claudeLabel: {
    marginTop: 28,
    marginBottom: 4,
  },
  field: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: colors.chip,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.ink,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 20,
    marginTop: 14,
  },
  status: {
    fontFamily: fonts.medium,
    fontSize: 17,
    lineHeight: 24,
    color: colors.ink,
  },
  statusError: {
    marginTop: 6,
  },
  server: {
    marginTop: 2,
  },
  small: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: colors.inkMuted,
  },
  note: {
    marginTop: 14,
  },
  error: {
    marginTop: 12,
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    color: colors.ink,
    borderLeftWidth: 2,
    borderLeftColor: colors.accent,
    paddingLeft: 10,
  },
  step: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 6,
  },
  stepNumber: {
    width: 22,
    fontFamily: fonts.heavy,
    fontSize: 16,
    lineHeight: 22,
    color: colors.ink,
  },
  stepBody: {
    flex: 1,
    gap: 4,
    alignItems: 'flex-start',
  },
  stepText: {
    fontFamily: fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    color: colors.ink,
  },
  value: {
    alignSelf: 'stretch',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: colors.chip,
    fontFamily: fonts.medium,
    fontSize: 15,
    color: colors.ink,
  },
  copy: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginHorizontal: -10,
    borderRadius: 999,
    cursor: 'pointer',
  },
  copyHovered: {
    backgroundColor: colors.hover,
  },
  copyText: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.ink,
    textDecorationLine: 'underline',
  },
  pressed: {
    opacity: 0.6,
  },
}));
