import { useState } from 'react';
import { Linking, Pressable, Text } from 'react-native';

import { useColors } from '../lib/theme';
import { enterActivates } from '../lib/web';
import { fonts, themed } from '../theme';

type Props = { label: string; url: string; canHover: boolean };

/** Unterstrichener Link nach außen (öffnet einen neuen Tab bzw. den Browser), mit ↗. */
export function LinkButton({ label, url, canHover }: Props) {
  const styles = getStyles(useColors());
  const [hovered, setHovered] = useState(false);
  const open = () => {
    Linking.openURL(url).catch(() => {});
  };
  return (
    <Pressable
      {...enterActivates(open)}
      onPress={open}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      role="link"
      aria-label={`${label}, öffnet ${url}`}
      style={({ pressed }) => [styles.link, canHover && hovered && styles.hovered, pressed && styles.pressed]}
    >
      <Text style={styles.text}>{label} ↗</Text>
    </Pressable>
  );
}

const getStyles = themed((colors) => ({
  link: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginHorizontal: -10,
    borderRadius: 999,
    cursor: 'pointer',
  },
  text: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.ink,
    textDecorationLine: 'underline',
  },
  hovered: {
    backgroundColor: colors.hover,
  },
  pressed: {
    opacity: 0.6,
  },
}));
