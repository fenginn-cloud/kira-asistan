import { useEffect, useRef } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LucideIcon } from 'lucide-react-native';
import { palette } from '@/lib/theme/colors';

export interface ActionSheetItem {
  label: string;
  icon?: LucideIcon;
  destructive?: boolean;
  onPress: () => void;
}

interface ActionSheetProps {
  visible: boolean;
  title?: string;
  items: ActionSheetItem[];
  onClose: () => void;
}

export function ActionSheet({ visible, title, items, onClose }: ActionSheetProps) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Uzun listelerde tabaka ekranı taşmasın; içerik kayabilsin.
  const maxListHeight = Math.max(height * 0.6, 240);

  // iOS bir Modal kapanırken ikinci bir Modal (ör. "Emin misiniz?") açamaz;
  // açılmak istenen pencere hiç görünmez. Bu yüzden seçilen işlem, tabaka
  // tamamen kapandıktan SONRA çalıştırılır (iOS: onDismiss; diğerleri: kısa gecikme).
  const pending = useRef<(() => void) | null>(null);
  const fallback = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runPending = () => {
    if (fallback.current) clearTimeout(fallback.current);
    fallback.current = null;
    const fn = pending.current;
    pending.current = null;
    fn?.();
  };
  useEffect(() => {
    if (visible || !pending.current) return;
    // onDismiss gelmezse (Android/web ya da beklenmedik durum) yine de çalıştır.
    fallback.current = setTimeout(runPending, Platform.OS === 'ios' ? 700 : 50);
    return () => {
      if (fallback.current) clearTimeout(fallback.current);
    };
  }, [visible]);
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      onDismiss={runPending}
    >
      <Pressable onPress={onClose} className="flex-1 justify-end bg-black/40">
        <Pressable
          onPress={(e) => e.stopPropagation()}
          className="p-3"
          style={{ paddingBottom: insets.bottom + 12 }}
        >
          <View className="overflow-hidden rounded-3xl bg-surface">
            {title ? (
              <Text className="px-5 pb-2 pt-4 text-center text-xs font-medium text-muted">
                {title}
              </Text>
            ) : null}
            <ScrollView
              style={{ maxHeight: maxListHeight }}
              bounces={false}
              showsVerticalScrollIndicator
              contentContainerStyle={{ flexGrow: 1 }}
            >
              {items.map((item, idx) => {
                const Icon = item.icon;
                const color = item.destructive ? palette.danger : palette.primary;
                return (
                  <Pressable
                    key={`${item.label}-${idx}`}
                    onPress={() => {
                      pending.current = item.onPress;
                      onClose();
                    }}
                    className={`flex-row items-center gap-3 px-5 py-4 active:bg-background ${
                      idx > 0 ? 'border-t border-border/60' : ''
                    }`}
                  >
                    {Icon ? <Icon size={20} color={color} /> : null}
                    <Text
                      className={`text-base font-medium ${
                        item.destructive ? 'text-danger' : 'text-foreground'
                      }`}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
          <Pressable
            onPress={onClose}
            className="mt-2 h-14 items-center justify-center rounded-3xl bg-surface active:opacity-80"
          >
            <Text className="text-base font-semibold text-muted">Kapat</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
