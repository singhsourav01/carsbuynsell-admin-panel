import React, { useState, useCallback, useEffect, memo } from "react";
import {
  View,
  Text,
  FlatList,
  ScrollView,
  Pressable,
  StyleSheet,
  Dimensions,
  RefreshControl,
  ActivityIndicator,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import { Colors } from "@/constants/colors";
import { useAuth } from "@/contexts/AuthContext";
import { formatCurrency, isAuctionEnded } from "@/utils/formatters";
import { sortCategoriesByPreferredSequence } from "@/utils/category-order";
import { CountdownTimer } from "@/components/CountdownTimer";
import { ListingSearchFilters, type VehicleFilters } from "@/components/ListingSearchFilters";
import { apiRequestDirect } from "@/lib/auth";
import { isClaimedListing } from "@/lib/subscription";

const { width } = Dimensions.get("window");
const CARD_W = (width - 48 - 12) / 2;

// Quick action buttons
const QUICK_ACTIONS = [
  { id: "live", icon: "hammer-outline", label: "VIEW LIVE\nAUCTIONS", color: "#FF6B6B", bg: "#FFF0F0", route: "/(tabs)/live" },
  { id: "buynow", icon: "flash-outline", label: "BUY NOW\nCARS", color: "#4361EE", bg: "#EEF2FF", route: "/(tabs)/buynow" },
  { id: "deals", icon: "receipt-outline", label: "MY\nDEALS", color: "#F59E0B", bg: "#FFFBEB", route: "/(tabs)/deals" },
] as const;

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

function FeaturedCard({ item, isActive }: { item: any; isActive: boolean }) {
  const isAuction = item.lst_type === "AUCTION";
  const imageUri = getFirstListingImageUri(item);
  return (
    <Pressable
      onPress={() => { router.push(`/listing/${item.lst_id}` as any); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
      style={[styles.featuredCard, { width: width - 48, marginRight: 16 }]}
    >
      {imageUri ? (
        <Image source={{ uri: imageUri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
      ) : (
        <LinearGradient colors={[Colors.hero, Colors.heroDark]} style={StyleSheet.absoluteFill} />
      )}
      <LinearGradient colors={["transparent", "rgba(0,0,0,0.75)"]} style={styles.featuredGradient} />
      <View style={styles.featuredTypeBadge}>
        <Text style={[styles.featuredTypeBadgeText, { color: isAuction ? "#FFD700" : Colors.success }]}>
          {isAuction ? (isAuctionEnded(item) ? "AUCTION ENDED" : "LIVE AUCTION") : "BUY NOW"}
        </Text>
      </View>
      {/* Category badge */}
      {item.category?.cat_name && (
        <View style={styles.featuredCatBadge}>
          <Text style={styles.featuredCatBadgeText}>{item.category.cat_name}</Text>
        </View>
      )}
      <View style={styles.featuredBottom}>
        <Text style={styles.featuredTitle} numberOfLines={1}>{item.lst_title}</Text>
        <Text style={styles.featuredSeller} numberOfLines={1}>by Admin</Text>
        <View style={styles.featuredPriceRow}>
          <Text style={styles.featuredPrice}>{formatCurrency(isAuction ? (item.lst_current_bid || item.lst_price) : item.lst_price)}</Text>
          {isAuction && item.lst_auction_end && <CountdownTimer endDate={item.lst_auction_end} compact />}
        </View>
        {isAuction && item.lst_bid_count > 0 && (
          <Text style={styles.featuredBidCount}>{item.lst_bid_count} bid{item.lst_bid_count !== 1 ? "s" : ""}</Text>
        )}
      </View>
    </Pressable>
  );
}
const MemoFeaturedCard = memo(FeaturedCard);

function RecentCard({ item }: { item: any }) {
  const isAuction = item.lst_type === "AUCTION";
  const imageUri = getFirstListingImageUri(item);
  return (
    <Pressable
      onPress={() => { router.push(`/listing/${item.lst_id}` as any); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
      style={[styles.recentCard, { width: CARD_W }]}
    >
      <View style={styles.recentImgWrap}>
        {imageUri ? (
          <Image source={{ uri: imageUri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
        ) : (
          <LinearGradient colors={[Colors.hero, Colors.heroDark]} style={StyleSheet.absoluteFill} />
        )}
        <View style={[styles.recentBadge, { backgroundColor: isAuction ? (isAuctionEnded(item) ? Colors.textMuted : "#FF6B6B") : Colors.success }]}>
          <Text style={styles.recentBadgeText}>{isAuction ? (isAuctionEnded(item) ? "ENDED" : "LIVE") : "BUY NOW"}</Text>
        </View>
      </View>
      <View style={styles.recentInfo}>
        <Text style={styles.recentTitle} numberOfLines={1}>{item.lst_title}</Text>
        <Text style={styles.recentCategory} numberOfLines={1}>{item.category?.cat_name || ""}</Text>
        <Text style={styles.recentPrice}>{formatCurrency(isAuction ? (item.lst_current_bid || item.lst_price) : item.lst_price)}</Text>
      </View>
    </Pressable>
  );
}
const MemoRecentCard = memo(RecentCard);

const EMPTY_FILTERS: VehicleFilters = {
  fuelType: [],
  transmission: [],
  bodyType: [],
  ownership: [],
};

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  // Re-filter claimed vehicles whenever this tab regains focus (e.g. after buying)
  const [, setFocusTick] = useState(0);
  useFocusEffect(React.useCallback(() => { setFocusTick((t) => t + 1); }, []));
  const [activeCategory, setActiveCategory] = useState("all");
  const [featuredIdx, setFeaturedIdx] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [appliedFilters, setAppliedFilters] = useState<VehicleFilters>(EMPTY_FILTERS);

  // API data
  const [featured, setFeatured] = useState<any[]>([]);
  const [recent, setRecent] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const timeout = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 350);
    return () => clearTimeout(timeout);
  }, [searchQuery]);

const fetchHome = useCallback(async (isRefresh = false) => {
  if (isRefresh) setIsRefreshing(true);

  try {
    const res = await apiRequestDirect(
      "GET",
      "http://65.2.10.30:3002/user/home"
    );

    const rawText = await res.text();

    let data: any = {};
    try {
      data = JSON.parse(rawText);
    } catch {}

    if (res.ok && data?.data) {
      setFeatured(data.data.featured || []);

      setCategories(
        sortCategoriesByPreferredSequence(
          data.data.categories || []
        )
      );
    }

  } catch {}

  finally {
    setIsLoading(false);
    setIsRefreshing(false);
  }
}, []);

const buildListingsUrl = useCallback((pageNum: number) => {
  const params = new URLSearchParams();
  if (debouncedSearch) params.set("search", debouncedSearch);
  if (activeCategory !== "all") params.set("category", activeCategory);
  if (appliedFilters.fuelType.length > 0) params.set("fuel_type", appliedFilters.fuelType.join(","));
  if (appliedFilters.transmission.length > 0) params.set("transmission", appliedFilters.transmission.join(","));
  if (appliedFilters.bodyType.length > 0) params.set("body_type", appliedFilters.bodyType.join(","));
  if (appliedFilters.ownership.length > 0) params.set("ownership", appliedFilters.ownership.join(","));
  params.set("page", String(pageNum));
  return `http://65.2.10.30:3002/user/listings?${params.toString()}`;
}, [debouncedSearch, activeCategory, appliedFilters]);

const fetchListings = useCallback(async (isRefresh = false) => {
  if (isRefresh) setIsRefreshing(true);

  try {
    const url = buildListingsUrl(1);
    const res = await apiRequestDirect("GET", url);
    const rawText = await res.text();
    let json: any = {};
    try { json = JSON.parse(rawText); } catch {}
    if (res.ok && json?.data) {
      setRecent((json.data.data || json.data.listings || []).filter((i: any) => !isClaimedListing(i)));
      setPage(1);
      setHasNextPage(json.data.pagination?.hasNextPage ?? false);
    }
  } catch {}

  setIsLoading(false);
  setIsRefreshing(false);
}, [buildListingsUrl]);

const loadMoreRecent = useCallback(async () => {
  if (loadingMore || !hasNextPage) return;
  setLoadingMore(true);

  try {
    const nextPage = page + 1;
    const url = buildListingsUrl(nextPage);
    const res = await apiRequestDirect("GET", url);
    const rawText = await res.text();
    let json: any = {};
    try { json = JSON.parse(rawText); } catch {}
    if (res.ok && json?.data) {
      const newListings = (json.data.data || json.data.listings || []).filter((i: any) => !isClaimedListing(i));
      if (newListings.length > 0) {
        setRecent(prev => [...prev, ...newListings]);
        setPage(nextPage);
        setHasNextPage(json.data.pagination?.hasNextPage ?? false);
      }
    }
  } catch {}

  setLoadingMore(false);
}, [loadingMore, hasNextPage, page, buildListingsUrl]);

useEffect(() => {
  fetchHome();
}, [fetchHome]);

useEffect(() => { fetchListings(); }, [fetchListings]);

const handleRefresh = useCallback(() => {
  setPage(1);
  setHasNextPage(true);
  fetchHome(true);
  fetchListings(true);
}, [fetchHome, fetchListings]);
  // Helper: search item against query
  function matchesQuery(item: any, query: string): boolean {
    const q = query.toLowerCase();
    return (
      item.lst_title?.toLowerCase().includes(q) ||
      item.lst_location?.toLowerCase().includes(q) ||
      item.location?.toLowerCase().includes(q) ||
      item.lst_city?.toLowerCase().includes(q) ||
      item.city?.toLowerCase().includes(q)
    );
  }

  // Filter by search + category
  const query = searchQuery.trim().toLowerCase();

  const visibleFeatured = featured.filter((item) => !isClaimedListing(item));
  const filteredFeatured = query
    ? visibleFeatured.filter((item) => matchesQuery(item, query))
    : visibleFeatured;

  const filteredRecent = recent.filter((i: any) => !isClaimedListing(i));

  const renderRecent = useCallback(({ item }: { item: any }) => <MemoRecentCard item={item} />, []);
  const keyExtractor = useCallback((item: any) => item.lst_id, []);

  const topPad = insets.top + (insets.top < 20 ? 67 : 0);

  const renderCategorySection = () => (
  <View style={styles.section}>
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.chipsScroll}
    >
      <Pressable
        onPress={() => setActiveCategory("all")}
        style={[
          styles.chip,
          activeCategory === "all" &&
            styles.chipActive,
        ]}
      >
        <Text
          style={[
            styles.chipText,
            activeCategory === "all" &&
              styles.chipTextActive,
          ]}
        >
          All
        </Text>
      </Pressable>

      {categories.map(cat => (
        <Pressable
          key={cat.cat_id}
          onPress={() =>
            setActiveCategory(cat.cat_id)
          }
          style={[
            styles.chip,
            activeCategory === cat.cat_id &&
              styles.chipActive,
          ]}
        >
          <Text
            style={[
              styles.chipText,
              activeCategory === cat.cat_id &&
                styles.chipTextActive,
            ]}
          >
            {cat.cat_name}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  </View>
);
  const renderFeaturedSection = () => (
  <View style={styles.section}>
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>
        Featured Listings
      </Text>

      <Text style={styles.premiumPicks}>
        PREMIUM PICKS
      </Text>
    </View>

    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.featuredScroll}
    >
      {filteredFeatured.map((item, i) => (
        <MemoFeaturedCard
          key={item.lst_id}
          item={item}
          isActive={i === featuredIdx}
        />
      ))}
    </ScrollView>
  </View>
);
  const renderHeader = () => (
  <>
    <ListingSearchFilters
      title="Find your next big profit."
      subtitle="Browse verified dealer-exclusive listings."
      searchPlaceholder="Search make, model, location..."
      heroColor={Colors.hero}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      categories={categories}
      selectedCategory={activeCategory}
      onCategorySelect={setActiveCategory}
      appliedFilters={appliedFilters}
      onApplyFilters={setAppliedFilters}
    />

    {/* QUICK ACTIONS */}

    <View style={styles.section}>
      <Text style={styles.sectionTitle}>
        Quick Actions
      </Text>

      <View style={styles.quickActionsRow}>
        {QUICK_ACTIONS.map(action => (
          <Pressable
            key={action.id}
            onPress={() => {
              router.push(action.route as any);
              Haptics.impactAsync(
                Haptics.ImpactFeedbackStyle.Light
              );
            }}
            style={({ pressed }) => [
              styles.quickActionCard,
              { opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <View
              style={[
                styles.quickActionIcon,
                { backgroundColor: action.bg },
              ]}
            >
              <Ionicons
                name={action.icon as any}
                size={22}
                color={action.color}
              />
            </View>

            <Text style={styles.quickActionLabel}>
              {action.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>

    {/* FEATURED SECTION */}

    {renderFeaturedSection()}

    {/* RECENT HEADER */}

    <View style={styles.section}>
      <Text style={styles.sectionTitle}>
        Recent Listings
      </Text>
    </View>
  </>
);
return (
  <View style={[styles.container, { paddingTop: topPad }]}>
<FlatList
  data={filteredRecent}
  renderItem={renderRecent}
  keyExtractor={keyExtractor}
  numColumns={2}
  columnWrapperStyle={styles.recentGrid}
  showsVerticalScrollIndicator={false}
  onEndReached={loadMoreRecent}
  onEndReachedThreshold={0.4}
  initialNumToRender={12}
  maxToRenderPerBatch={10}
  windowSize={5}
  refreshControl={
    <RefreshControl
      refreshing={isRefreshing}
      onRefresh={handleRefresh}
      tintColor={Colors.primary}
    />
  }
  ListHeaderComponent={renderHeader()}
  ListFooterComponent={
    loadingMore ? (
      <ActivityIndicator style={{ marginVertical: 20 }} />
    ) : null
  }
  ListFooterComponentStyle={{ paddingBottom: 40 }}
/>
  </View>
);
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  heroBanner: {
    marginHorizontal: 16,
    marginBottom: 24,
    backgroundColor: Colors.hero,
    borderRadius: 20,
    padding: 24,
    gap: 8,
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 8,
  },
  heroTitle: { fontSize: 22, fontFamily: "Urbanist_700Bold", color: "#fff", lineHeight: 30 },
  heroSubtitle: { fontSize: 14, fontFamily: "Urbanist_400Regular", color: "rgba(255,255,255,0.8)", marginBottom: 4 },
  heroSearch: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(255,255,255,0.15)",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  heroSearchFocused: {
    backgroundColor: "#fff",
  },
  heroSearchInput: { flex: 1, fontSize: 14, fontFamily: "Urbanist_400Regular", color: "#fff", padding: 0 },
  heroSearchInputFocused: { color: Colors.text },
  section: { marginBottom: 24 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, marginBottom: 14 },
  sectionTitle: { fontSize: 18, fontFamily: "Urbanist_700Bold", color: Colors.text, paddingHorizontal: 16, marginBottom: 14 },
  premiumPicks: { fontSize: 11, fontFamily: "Urbanist_700Bold", color: Colors.primary, letterSpacing: 0.5 },
  quickActionsRow: { flexDirection: "row", paddingHorizontal: 16, gap: 12 },
  quickActionCard: {
    flex: 1, backgroundColor: Colors.card, borderRadius: 16, padding: 14, alignItems: "center", gap: 10,
    shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2,
  },
  quickActionIcon: { width: 48, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  quickActionLabel: { fontSize: 10, fontFamily: "Urbanist_700Bold", color: Colors.text, textAlign: "center", lineHeight: 14 },
  featuredScroll: { paddingHorizontal: 16 },
  featuredCard: {
    aspectRatio: 16 / 9, borderRadius: 16, overflow: "hidden", position: "relative",
    shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.12, shadowRadius: 12, elevation: 4,
  },
  featuredGradient: { ...StyleSheet.absoluteFillObject, top: "30%" },
  featuredTypeBadge: {
    position: "absolute", top: 12, left: 12,
    backgroundColor: "rgba(0,0,0,0.55)", borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4,
  },
  featuredTypeBadgeText: { fontSize: 10, fontFamily: "Urbanist_700Bold", letterSpacing: 0.5 },
  featuredCatBadge: {
    position: "absolute", top: 12, right: 12,
    backgroundColor: "rgba(255,255,255,0.2)", borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4,
  },
  featuredCatBadgeText: { fontSize: 10, fontFamily: "Urbanist_600SemiBold", color: "#fff" },
  featuredBottom: { position: "absolute", bottom: 14, left: 14, right: 14, gap: 2 },
  featuredTitle: { fontSize: 16, fontFamily: "Urbanist_700Bold", color: "#fff" },
  featuredSeller: { fontSize: 12, fontFamily: "Urbanist_400Regular", color: "rgba(255,255,255,0.7)" },
  featuredPriceRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 2 },
  featuredPrice: { fontSize: 18, fontFamily: "Urbanist_700Bold", color: "#FFD700" },
  featuredBidCount: { fontSize: 11, fontFamily: "Urbanist_500Medium", color: "rgba(255,255,255,0.6)" },
  dotsRow: { flexDirection: "row", justifyContent: "center", gap: 6, marginTop: 10 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: Colors.inputBorder },
  dotActive: { width: 18, backgroundColor: Colors.primary },
  chipsScroll: { paddingHorizontal: 16, gap: 10 },
  chip: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 20, backgroundColor: Colors.card, borderWidth: 1, borderColor: Colors.cardBorder },
  chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { fontSize: 14, fontFamily: "Urbanist_600SemiBold", color: Colors.textSecondary },
  chipTextActive: { color: "#fff" },
  recentGrid: { paddingHorizontal: 16, gap: 12, marginBottom: 12 },
  recentCard: {
    backgroundColor: Colors.card, borderRadius: 14, overflow: "hidden",
    shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2,
  },
  recentImgWrap: { aspectRatio: 4 / 3, position: "relative" },
  recentBadge: { position: "absolute", top: 8, left: 8, borderRadius: 5, paddingHorizontal: 7, paddingVertical: 3 },
  recentBadgeText: { fontSize: 9, fontFamily: "Urbanist_700Bold", color: "#fff" },
  recentInfo: { padding: 10, gap: 3 },
  recentTitle: { fontSize: 13, fontFamily: "Urbanist_600SemiBold", color: Colors.text },
  recentCategory: { fontSize: 11, fontFamily: "Urbanist_400Regular", color: Colors.textMuted },
  recentPrice: { fontSize: 14, fontFamily: "Urbanist_700Bold", color: Colors.primary },
});
