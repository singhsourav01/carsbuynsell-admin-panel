import React, { useEffect, useRef, useState } from "react";
import {
    Modal,
    View,
    Text,
    ScrollView,
    Pressable,
    StyleSheet,
    StatusBar,
    useWindowDimensions,
} from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

interface Props {
    visible: boolean;
    images: string[];
    /** Index of the image that was tapped — the viewer opens on it. */
    initialIndex?: number;
    onClose: () => void;
}

/**
 * Full-screen image viewer. Shows the whole image (contain, not cropped),
 * swipe left/right to move between images, tap the X / back button / dark
 * area to close.
 */
export function ImageViewerModal({ visible, images, initialIndex = 0, onClose }: Props) {
    const { width, height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const scrollRef = useRef<ScrollView>(null);
    const [index, setIndex] = useState(initialIndex);

    // Re-open on the tapped image each time the viewer is shown
    useEffect(() => {
        if (visible) {
            setIndex(initialIndex);
            scrollRef.current?.scrollTo({ x: initialIndex * width, animated: false });
        }
    }, [visible, initialIndex, width]);

    return (
        <Modal
            visible={visible}
            transparent
            animationType="fade"
            statusBarTranslucent
            onRequestClose={onClose}
        >
            <View style={s.backdrop}>
                <StatusBar hidden={visible} />
                <ScrollView
                    ref={scrollRef}
                    horizontal
                    pagingEnabled
                    showsHorizontalScrollIndicator={false}
                    contentOffset={{ x: initialIndex * width, y: 0 }}
                    onLayout={() => scrollRef.current?.scrollTo({ x: initialIndex * width, animated: false })}
                    onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
                >
                    {images.map((uri, i) => (
                        <Pressable key={i} onPress={onClose} style={{ width, height }}>
                            <Image
                                source={{ uri }}
                                style={{ width, height }}
                                contentFit="contain"
                                transition={200}
                            />
                        </Pressable>
                    ))}
                </ScrollView>

                <Pressable
                    onPress={onClose}
                    hitSlop={12}
                    style={[s.closeBtn, { top: insets.top + 12 }]}
                    accessibilityLabel="Close image"
                >
                    <Ionicons name="close" size={24} color="#fff" />
                </Pressable>

                {images.length > 1 && (
                    <View style={[s.counter, { bottom: insets.bottom + 24 }]}>
                        <Text style={s.counterText}>
                            {index + 1} / {images.length}
                        </Text>
                    </View>
                )}
            </View>
        </Modal>
    );
}

const s = StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.95)" },
    closeBtn: {
        position: "absolute",
        right: 16,
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: "rgba(255,255,255,0.18)",
        alignItems: "center",
        justifyContent: "center",
    },
    counter: {
        position: "absolute",
        alignSelf: "center",
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: 14,
        backgroundColor: "rgba(0,0,0,0.55)",
    },
    counterText: { color: "#fff", fontSize: 13, fontFamily: "Urbanist_600SemiBold" },
});
