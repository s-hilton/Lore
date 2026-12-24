// A sheet of paper that slides up over the screen, with a title, a close button and, if given, buttons
// that stay along the bottom.
import type { PropsWithChildren, ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, usePalette } from '@/components/ui';
import { shade } from '@/lib/design';
import { serif } from '@/lib/fonts';

export function Sheet({ visible, title, sub, onClose, footer, children }: PropsWithChildren<{ visible: boolean; title?: string; sub?: string; onClose: () => void; footer?: ReactNode }>) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { backgroundColor: p.paper, paddingBottom: insets.bottom + 16 }]}>
          <View style={[styles.handle, { backgroundColor: shade(p.paper, -0.25) }]} />
          <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
            <Icon name="close" size={24} color={p.paperInk} />
          </Pressable>
          {!!title && (
            <View style={styles.head}>
              <Text accessibilityRole="header" style={[styles.title, { color: p.paperInk }]}>{title}</Text>
              {!!sub && <Text style={{ color: p.paperInk, opacity: 0.7, fontSize: 13, lineHeight: 18 }}>{sub}</Text>}
            </View>
          )}
          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingBottom: 8 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
          {!!footer && <View style={[styles.footer, { borderTopColor: shade(p.paper, -0.12) }]}>{footer}</View>}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { maxHeight: '90%', width: '100%', maxWidth: 720, alignSelf: 'center', borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 18, paddingTop: 10 },
  handle: { width: 44, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 8 },
  close: { position: 'absolute', right: 14, top: 12, zIndex: 2 },
  head: { paddingRight: 32, marginBottom: 6, gap: 2 },
  title: { fontFamily: serif, fontSize: 21, fontWeight: '700' },
  footer: { borderTopWidth: 1, paddingTop: 12, gap: 8 },
});
