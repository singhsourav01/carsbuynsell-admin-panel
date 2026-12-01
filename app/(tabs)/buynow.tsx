import React, { useState, useCallback, useEffect, memo } from "react";
import {
  View, Text, FlatList, Pressable, StyleSheet,
  ActivityIndicator, RefreshControl, Alert,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import { Colors } from "@/constants/colors";
import { formatCurrency } from "@/utils/formatters";
import { apiRequestDirect } from "@/lib/auth";
import { SubscriptionModal } from "@/components/SubscriptionModal";
import { BuyConfirmModal } from "@/components/BuyConfirmModal";
import { markListingClaimed } from "@/lib/claimed-listings";
import { alertSlotsFull, canBidOn, fetchMySubscription, isClaimedListing } from "@/lib/subscription";
import { ListingSearchFilters, type ListingCategory, type VehicleFilters } from "@/components/ListingSearchFilters";

const EMPTY_FILTERS: VehicleFilters = {
  fuelType: [],
  transmission: [],
  bodyType: [],
  ownership: [],
};

function getFirstListingImageUri(item: any): string | undefined {
  const firstImage = item?.images?.[0] || item?.user_portfolio?.[0];
  if (!firstImage) return undefined;
  if (typeof firstImage === "string") return firstImage;
  return (
    firstImage.url ||
    firstImage.file_url ||
    firstImage.file_signed_url ||
    firstImage.signed_url ||
    firstImage.image_url
  );
}

const VCard = memo(function VCard({ item, onBuyNow }: { item: any; onBuyNow: () => void }) {
  const imageUri = getFirstListingImageUri(item);
  return (
    <Pressable onPress={() => { router.push(`/listing/${item.lst_id}` as any); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }} style={({ pressed }) => [styles.card, { opacity: pressed ? 0.95 : 1 }]}>
      <View style={styles.imgWrap}>
        {imageUri ? (
          <Image source={{ uri: imageUri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
        ) : (
          <LinearGradient colors={[Colors.hero, Colors.heroDark]} style={StyleSheet.absoluteFill} />
        )}
        <View style={styles.badge}><Ionicons name="pricetag" size={9} color="#fff" /><Text style={styles.badgeText}>BUY NOW</Text></View>
      </View>
      <View style={styles.body}>
        <Text style={styles.cardTitle} numberOfLines={1}>{item.lst_title}</Text>
        <Text style={styles.cardMeta} numberOfLines={1}>{item.category?.cat_name || ""} · Admin</Text>
        <View style={styles.priceRow}>
          <Text style={styles.price}>{formatCurrency(item.lst_price)}</Text>
          <Pressable
            onPress={(e) => { e.stopPropagation?.(); onBuyNow(); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); }}
            style={styles.buyBtn}
          >
            <LinearGradient colors={[Colors.heroLight, Colors.hero]} style={styles.buyBtnGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}>
              <Ionicons name="pricetag" size={12} color="#fff" />
              <Text style={styles.buyBtnText}>Buy Now</Text>
            </LinearGradient>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
});

export default function BuyNowScreen() {
  const insets = useSafeAreaInsets();
  // Re-filter claimed vehicles whenever this tab regains focus (e.g. after buying on the detail page)
  const [, setFocusTick] = useState(0);
  useFocusEffect(useCallback(() => { setFocusTick((t) => t + 1); }, []));
  const topPad = insets.top + (insets.top < 20 ? 67 : 0);

  const [listings, setListings] = useState<any[]>([]);
  const [categories, setCategories] = useState<ListingCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [appliedFilters, setAppliedFilters] = useState<VehicleFilters>(EMPTY_FILTERS);
  const [subVisible, setSubVisible] = useState(false);
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [buyingItem, setBuyingItem] = useState<string | null>(null);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState<number | null>(null);

  useEffect(() => {
    const timeout = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 350);

    return () => clearTimeout(timeout);
  }, [searchQuery]);

  const executeBuyNow = useCallback(async (item: any) => {
    setBuyingItem(item.lst_id);
    try {
      const res = await apiRequestDirect(
        "POST",
        `http://65.2.10.30:3002/user/listings/${item.lst_id}/buy`,
        {
          listing_title: item.lst_title,
          listing_price: Number(item.lst_price) || 0,
        },
        true,
      );
      const rawText = await res.text();
      let data: any = {};
      try { data = JSON.parse(rawText); } catch { data = {}; }
      if (res.ok) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        // The vehicle is now reserved for this buyer, so it leaves the shared list.
        markListingClaimed(item.lst_id);
        setListings((prev) => prev.filter((i) => i.lst_id !== item.lst_id));
        setTotalCount((c) => (c === null ? c : Math.max(0, c - 1)));
        Alert.alert("Purchase Successful!", data?.message || "You have successfully purchased this vehicle.");
      } else if (res.status === 409) {
        // Another buyer got there first — drop it from the list.
        markListingClaimed(item.lst_id);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setListings((prev) => prev.filter((i) => i.lst_id !== item.lst_id));
        setTotalCount((c) => (c === null ? c : Math.max(0, c - 1)));
        Alert.alert("Vehicle Unavailable", data?.message || "This vehicle has just been taken by another buyer.");
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        Alert.alert("Purchase Failed", data?.message || "Something went wrong. Please try again.");
      }
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert("Network Error", "Please check your connection and try again.");
    } finally {
      setBuyingItem(null);
    }
  }, []);

  const handleBuyNowPress = useCallback(async (item: any) => {
    setSelectedItem(item);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    try {
      const sub = await fetchMySubscription();
      console.log("[DEBUG-SUB] buynow.tsx Subscription:", sub);

      if (sub && canBidOn(sub, String(item.lst_id))) {
        setConfirmVisible(true);
      } else if (sub) {
        // Subscribed but all slots occupied — offer a new subscription
        alertSlotsFull(() => setSubVisible(true));
      } else {
        setSubVisible(true);
      }

    } catch (err) {
      console.error("[DEBUG-SUB] buynow.tsx check error:", err);
      setSubVisible(true);
    }

  }, []);

  const fetchCategories = useCallback(async () => {
    try {
      const res = await apiRequestDirect("GET", "http://65.2.10.30:3002/user/home");
      const rawText = await res.text();
      let data: any = {};
      try { data = JSON.parse(rawText); } catch { data = {}; }
      if (res.ok) {
        setCategories(data?.data?.categories || []);
      }
    } catch {
      setCategories([]);
    }
  }, []);

  const buildListingsUrl = useCallback((pageNum: number) => {
    const params = new URLSearchParams({ type: "BUY_NOW" });

    if (debouncedSearch) params.set("search", debouncedSearch);
    if (selectedCategory !== "all") params.set("category", selectedCategory);
    if (appliedFilters.fuelType.length > 0) params.set("fuel_type", appliedFilters.fuelType.join(","));
    if (appliedFilters.transmission.length > 0) params.set("transmission", appliedFilters.transmission.join(","));
    if (appliedFilters.bodyType.length > 0) params.set("body_type", appliedFilters.bodyType.join(","));
    if (appliedFilters.ownership.length > 0) params.set("ownership", appliedFilters.ownership.join(","));
    params.set("page", String(pageNum));

    return `http://65.2.10.30:3002/user/listings?${params.toString()}`;
  }, [appliedFilters, debouncedSearch, selectedCategory]);

  // Only Buy Now vehicles belong in this section
  // and vehicles already claimed by a buyer must not be shown to anyone else.
  const onlyBuyNow = (items: any[]) => items.filter((i) =>
    (!i?.lst_type || i.lst_type === "BUY_NOW") &&
    !isClaimedListing(i),
  );

  const parseListings = (data: any) => {
    // Response could be data.data.data or data.data (array) or data.data.listings
    const items = data?.data?.data || data?.data?.listings || (Array.isArray(data?.data) ? data.data : []);
    return onlyBuyNow(items);
  };

  const fetchListings = useCallback(async (isRefresh = false) => {
    if (isRefresh) setIsRefreshing(true);

    try {
      const res = await apiRequestDirect("GET", buildListingsUrl(1));
      const rawText = await res.text();
      let data: any = {};
      try { data = JSON.parse(rawText); } catch { data = {}; }
      if (res.ok) {
        setListings(parseListings(data));
        setPage(1);
        setHasNextPage(data?.data?.pagination?.hasNextPage ?? false);
        setTotalCount(data?.data?.pagination?.total ?? null);
      }
    } catch { /* ignore */ }
    finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [buildListingsUrl]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasNextPage) return;
    setLoadingMore(true);
    try {
      const nextPage = page + 1;
      const res = await apiRequestDirect("GET", buildListingsUrl(nextPage));
      const rawText = await res.text();
      let data: any = {};
      try { data = JSON.parse(rawText); } catch { data = {}; }
      if (res.ok) {
        const more = parseListings(data);
        setListings((prev) => {
          const seen = new Set(prev.map((i) => i.lst_id));
          return [...prev, ...more.filter((i) => !seen.has(i.lst_id))];
        });
        setPage(nextPage);
        setHasNextPage(data?.data?.pagination?.hasNextPage ?? false);
      } else {
        setHasNextPage(false);
      }
    } catch { /* ignore */ }
    finally { setLoadingMore(false); }
  }, [loadingMore, hasNextPage, page, buildListingsUrl]);

  useEffect(() => { fetchListings(); }, [fetchListings]);

  useEffect(() => { fetchCategories(); }, [fetchCategories]);

  const handleRefresh = useCallback(() => { fetchListings(true); }, [fetchListings]);

  const keyExtractor = useCallback((item: any) => item.lst_id, []);
  const renderItem = useCallback(({ item }: { item: any }) => (
    <VCard item={item} onBuyNow={() => handleBuyNowPress(item)} />
  ), [handleBuyNowPress]);

  return (
    <View style={[styles.container, { paddingTop: topPad }]}>
      <View style={styles.header}>
        <Text style={styles.pageTitle}>Buy Now</Text>
        <Text style={styles.pageSub}>{totalCount ?? listings.length} vehicle{(totalCount ?? listings.length) !== 1 ? "s" : ""} available</Text>
      </View>

      <ListingSearchFilters
        title="Direct Buy Inventory"
        subtitle="Get vehicles instantly at a fixed price."
        searchPlaceholder="Search make, model..."
        heroColor="#2563eb"
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        categories={categories}
        selectedCategory={selectedCategory}
        onCategorySelect={setSelectedCategory}
        appliedFilters={appliedFilters}
        onApplyFilters={setAppliedFilters}
      />

      {isLoading ? <View style={styles.loadWrap}><ActivityIndicator size="large" color={Colors.primary} /></View> : (
        <FlatList data={listings.filter((i) => !isClaimedListing(i))} renderItem={renderItem} keyExtractor={keyExtractor}
          contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}
          onEndReached={loadMore} onEndReachedThreshold={0.4}
          ListFooterComponent={loadingMore ? <ActivityIndicator style={{ marginVertical: 16 }} color={Colors.primary} /> : null}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} tintColor={Colors.primary} />}
          ListEmptyComponent={<View style={styles.empty}><Ionicons name="car-outline" size={48} color={Colors.textMuted} /><Text style={styles.emptyTitle}>No Vehicles</Text><Text style={styles.emptySub}>Try changing your search or filters</Text></View>}
        />
      )}
      <SubscriptionModal
        visible={subVisible}
        onClose={() => setSubVisible(false)}
        onSuccess={() => {
          setSubVisible(false);
          if (selectedItem) setConfirmVisible(true);
        }}
      />
      <BuyConfirmModal
        visible={confirmVisible}
        title={selectedItem?.lst_title}
        priceLabel={selectedItem ? formatCurrency(selectedItem.lst_price) : undefined}
        loading={!!buyingItem}
        onCancel={() => setConfirmVisible(false)}
        onBuy={async () => {
          if (!selectedItem) return;
          await executeBuyNow(selectedItem);
          setConfirmVisible(false);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: { paddingHorizontal: 16, paddingBottom: 8 },
  pageTitle: { fontSize: 24, fontFamily: "Urbanist_700Bold", color: Colors.text },
  pageSub: { fontSize: 13, fontFamily: "Urbanist_400Regular", color: Colors.textSecondary, marginTop: 2 },
  loadWrap: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 100, gap: 14 },
  card: { backgroundColor: Colors.card, borderRadius: 18, overflow: "hidden", borderWidth: 1, borderColor: Colors.cardBorder, shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2 },
  imgWrap: { aspectRatio: 16 / 9, position: "relative" },
  badge: { position: "absolute", top: 12, left: 12, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: Colors.success, borderRadius: 7, paddingHorizontal: 9, paddingVertical: 4 },
  badgeText: { fontSize: 9, fontFamily: "Urbanist_700Bold", color: "#fff" },
  body: { padding: 14, gap: 6 },
  cardTitle: { fontSize: 16, fontFamily: "Urbanist_700Bold", color: Colors.text },
  cardMeta: { fontSize: 13, fontFamily: "Urbanist_400Regular", color: Colors.textSecondary },
  priceRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  price: { fontSize: 20, fontFamily: "Urbanist_700Bold", color: Colors.primary },
  buyBtn: { borderRadius: 10, overflow: "hidden" },
  buyBtnGrad: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, paddingVertical: 9 },
  buyBtnText: { fontSize: 12, fontFamily: "Urbanist_700Bold", color: "#fff" },
  empty: { alignItems: "center", paddingTop: 80, gap: 12 },
  emptyTitle: { fontSize: 20, fontFamily: "Urbanist_700Bold", color: Colors.text },
  emptySub: { fontSize: 14, fontFamily: "Urbanist_400Regular", color: Colors.textSecondary },
});
