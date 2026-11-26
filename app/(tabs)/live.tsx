import React, { useState, useCallback, useEffect, useRef, memo } from "react";
import {
  View, Text, FlatList, Pressable, StyleSheet, Modal,
  TextInput, ActivityIndicator, Alert, RefreshControl,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import { Colors } from "@/constants/colors";
import { CountdownTimer } from "@/components/CountdownTimer";
import { SubscriptionModal } from "@/components/SubscriptionModal";
import { ListingSearchFilters, type ListingCategory, type VehicleFilters } from "@/components/ListingSearchFilters";
import { formatCurrency, isAuctionEnded } from "@/utils/formatters";
import { apiRequestDirect } from "@/lib/auth";
import { canBidOn, fetchMySubscription, getSlots, SLOTS_FULL_MESSAGE, type ActiveSubscription } from "@/lib/subscription";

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

function BidSheet({ auction, visible, onClose, onBidSuccess }: { auction: any | null; visible: boolean; onClose: () => void; onBidSuccess: (bid: number) => void }) {
  const [bidAmount, setBidAmount] = useState("");
  const [loading, setLoading] = useState(false);
  const lastBidTime = useRef(0);
  const [, setClockTick] = useState(0);

  useEffect(() => {
    if (!auction?.lst_auction_end) return;
    const interval = setInterval(() => setClockTick((t) => t + 1), 1000);
    return () => clearInterval(interval);
  }, [auction?.lst_auction_end]);

  if (!auction) return null;

  const currentBid = Number(auction.lst_current_bid || auction.lst_price || 0);
  const minIncrement = Number(auction.lst_min_increment || 1);
  const minBid = currentBid + minIncrement;
  const ended = isAuctionEnded(auction);

  const handleBid = async () => {
    if (isAuctionEnded(auction)) { Alert.alert("Auction Ended", "This auction has ended. You can no longer place a bid."); return; }
    const now = Date.now();
    if (now - lastBidTime.current < 2000) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); return; }
    const amount = parseInt(bidAmount.replace(/,/g, ""), 10);
    if (isNaN(amount) || amount < minBid) { Alert.alert("Invalid Bid", `Minimum bid is ${formatCurrency(minBid)}`); return; }
    lastBidTime.current = now;
    setLoading(true);
    try {
      const res = await apiRequestDirect("POST", `http://65.2.10.30:3002/user/listings/${auction.lst_id}/bid`, { bid_amount: amount, auction_end: auction.lst_auction_end }, true);
      const rawText = await res.text();
      let data: any = {};
      try { data = JSON.parse(rawText); } catch { data = {}; }
      if (res.ok) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        onBidSuccess(amount); onClose(); setBidAmount("");
      } else {
        Alert.alert("Error", data?.message || "Failed to place bid.");
      }
    } catch { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error); }
    finally { setLoading(false); }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={bidS.overlay}>
        <View style={bidS.sheet}>
          <View style={bidS.grabber} />
          <View style={bidS.header}>
            <Text style={bidS.title}>Place Bid</Text>
            <Pressable onPress={onClose} style={bidS.closeBtn}><Ionicons name="close" size={20} color={Colors.textSecondary} /></Pressable>
          </View>
          <View style={bidS.auctionInfo}>
            <Text style={bidS.auctionTitle} numberOfLines={1}>{auction.lst_title}</Text>
            <View style={bidS.bidRow}>
              <View><Text style={bidS.bidLabel}>Current Bid</Text><Text style={bidS.bidValue}>{formatCurrency(currentBid)}</Text></View>
              {auction.lst_auction_end && <CountdownTimer endDate={auction.lst_auction_end} compact />}
            </View>
          </View>
          <View style={bidS.minInfo}><Ionicons name="information-circle-outline" size={13} color={Colors.info} /><Text style={bidS.minText}>Min: {formatCurrency(minBid)}</Text></View>
          <View style={[bidS.quickRow, { opacity: ended ? 0.5 : 1 }]}>
            {[1, 2, 3].map(m => (
              <Pressable key={m} onPress={() => { setBidAmount(String(currentBid + minIncrement * m)); Haptics.selectionAsync(); }} style={bidS.quickBtn} disabled={ended}>
                <Text style={bidS.quickText}>+{formatCurrency(minIncrement * m)}</Text>
              </Pressable>
            ))}
          </View>
          <View style={[bidS.inputWrap, { opacity: ended ? 0.5 : 1 }]}>
            <Text style={bidS.rupee}>₹</Text>
            <TextInput style={bidS.input} value={bidAmount} onChangeText={setBidAmount} placeholder={String(minBid)} placeholderTextColor={Colors.textMuted} keyboardType="numeric" returnKeyType="done" editable={!ended} />
          </View>
          <Pressable style={({ pressed }) => [bidS.bidBtn, { opacity: ended ? 0.6 : pressed ? 0.85 : 1 }]} onPress={handleBid} disabled={loading || ended}>
            <LinearGradient colors={ended ? [Colors.textMuted, Colors.textMuted] : [Colors.heroLight, Colors.hero]} style={bidS.bidBtnGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}>
              {loading ? <ActivityIndicator color="#fff" /> : ended ? <><Ionicons name="close-circle" size={16} color="#fff" /><Text style={bidS.bidBtnText}>Auction Ended</Text></> : <><Ionicons name="flash" size={16} color="#fff" /><Text style={bidS.bidBtnText}>Place Bid</Text></>}
            </LinearGradient>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const AuctionCard = memo(function AuctionCard({ item, onBidNow, onAuctionExpire }: { item: any; onBidNow: () => void; onAuctionExpire?: (listingId: string) => void }) {
  const [expired, setExpired] = useState(false);
  const expiredRef = useRef(false);
  const imageUri = getFirstListingImageUri(item);
  const currentBid = Number(item.lst_current_bid || item.lst_price || 0);
  const ended = isAuctionEnded(item) || expired;

  const handleExpire = useCallback(() => {
    setExpired(true);
    if (!expiredRef.current) {
      expiredRef.current = true;
      onAuctionExpire?.(item.lst_id);
    }
  }, [item.lst_id, onAuctionExpire]);

  return (
    <Pressable onPress={() => { router.push(`/listing/${item.lst_id}` as any); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }} style={({ pressed }) => [styles.card, { opacity: pressed ? 0.95 : 1 }]}>
      <View style={styles.imgWrap}>
        {imageUri ? (
          <Image source={{ uri: imageUri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
        ) : (
          <LinearGradient colors={[Colors.hero, Colors.heroDark]} style={StyleSheet.absoluteFill} />
        )}
        <LinearGradient colors={["transparent", "rgba(0,0,0,0.6)"]} style={styles.imgGrad} />
        <View style={styles.liveBadge}><View style={styles.liveDot} /><Text style={styles.liveBadgeText}>LIVE</Text></View>
        {item.lst_auction_end && <View style={styles.timerWrap}><CountdownTimer endDate={item.lst_auction_end} compact onExpire={handleExpire} /></View>}
      </View>
      <View style={styles.cardBody}>
        <View style={styles.titleRow}>
          <Text style={styles.cardTitle} numberOfLines={1}>{item.lst_title}</Text>
          {item.category?.cat_name && <View style={styles.catTag}><Text style={styles.catTagText}>{item.category.cat_name}</Text></View>}
        </View>
        <View style={styles.metaRow}>
          <View style={styles.metaItem}><Ionicons name="person-outline" size={12} color={Colors.textMuted} /><Text style={styles.metaText}>Admin</Text></View>
          {item.lst_bid_count > 0 && <View style={styles.metaItem}><Ionicons name="people-outline" size={12} color={Colors.textMuted} /><Text style={styles.metaText}>{item.lst_bid_count} bids</Text></View>}
        </View>
        <View style={styles.bottomRow}>
          <View><Text style={styles.bidLabel}>Current Bid</Text><Text style={styles.bidValue}>{formatCurrency(currentBid)}</Text></View>
          <Pressable onPress={(e) => { e.stopPropagation?.(); onBidNow(); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); }} style={[styles.bidNowBtn, ended && { opacity: 0.6 }]} disabled={ended}><LinearGradient colors={ended ? [Colors.textMuted, Colors.textMuted] : [Colors.heroLight, Colors.hero]} style={styles.bidNowGrad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}><Ionicons name={ended ? "close-circle" : "flash"} size={13} color="#fff" /><Text style={styles.bidNowText}>{ended ? "Ended" : "Bid Now"}</Text></LinearGradient></Pressable>
        </View>
      </View>
    </Pressable>
  );
});

export default function LiveScreen() {
  const insets = useSafeAreaInsets();
  const [selectedAuction, setSelectedAuction] = useState<any>(null);
  const [bidVisible, setBidVisible] = useState(false);
  const [subVisible, setSubVisible] = useState(false);
  const [localBids, setLocalBids] = useState<Record<string, number>>({});
  const [checkingSub, setCheckingSub] = useState(false);
  const [mySub, setMySub] = useState<ActiveSubscription | null>(null);
  const topPad = insets.top + (insets.top < 20 ? 67 : 0);

  // Keep the slot counter in the header current: on focus, after a bid, after subscribing
  const loadMySub = useCallback(async () => {
    setMySub(await fetchMySubscription());
  }, []);
  useFocusEffect(useCallback(() => { loadMySub(); }, [loadMySub]));

  const showSlotDetails = useCallback(() => {
    if (!mySub) { setSubVisible(true); return; }
    const { used, total, available } = getSlots(mySub);
    const now = Date.now();
    const engs = mySub.engagements ?? [];
    // An auction that has already ended but still holds a slot is one the user won
    const isWon = (e: (typeof engs)[number]) =>
      e.eng_type === "AUCTION" && !!e.listing?.lst_auction_end &&
      new Date(e.listing.lst_auction_end).getTime() <= now;
    const titles = engs.map(e => {
      const tag = e.eng_type === "BUY_NOW" ? " (Buy Now)" : isWon(e) ? " (Won)" : "";
      return `• ${e.listing?.lst_title ?? "Vehicle"}${tag}`;
    }).join("\n");
    Alert.alert(
      `${available} of ${total} slots free`,
      `You can be in up to ${total} auctions / Buy Now requests at a time. You are in ${used}.` +
        (titles ? `\n\n${titles}` : "") +
        "\n\nA slot frees up automatically when an auction you didn't win ends. " +
        "Auctions you win and Buy Now purchases keep their slot.",
    );
  }, [mySub]);

  // FIX #4: Client no longer calls close-auction. Slot restoration is handled
  // exclusively server-side (closeExpiredAuctions runs every 60s on the backend).
  // Allowing clients to trigger this was a security risk — any user could free slots early.
  const handleAuctionExpire = useCallback((_listingId: string) => {
    // Intentional no-op: server auto-closes expired auctions.
  }, []);

  const handleBidNowPress = useCallback(async (auction: any) => {
    if (isAuctionEnded(auction)) {
      Alert.alert("Auction Ended", "This auction has ended. You can no longer place a bid.");
      return;
    }
    console.log("handleBidNowPress", auction);
    setSelectedAuction(auction);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    // Check if user already has an active subscription
    setCheckingSub(true);
    try {
      const sub = await fetchMySubscription();
      setMySub(sub);

      if (sub && canBidOn(sub, auction.lst_id)) {
        setBidVisible(true);
      } else if (sub) {
        // Subscribed but all 3 slots are occupied — wait, don't repurchase
        Alert.alert(
          "Slots Full",
          SLOTS_FULL_MESSAGE,
          [{ text: "OK" }]
        );
      } else {
        setSubVisible(true);
      }
    } catch (err) {
      console.error("[DEBUG-SUB] live.tsx check error:", err);
      setSubVisible(true);
    } finally {
      setCheckingSub(false);
    }
  }, []);

  // API data
  const [auctions, setAuctions] = useState<any[]>([]);
  const [categories, setCategories] = useState<ListingCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [appliedFilters, setAppliedFilters] = useState<VehicleFilters>(EMPTY_FILTERS);

  useEffect(() => {
    const timeout = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 350);

    return () => clearTimeout(timeout);
  }, [searchQuery]);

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

  const fetchAuctions = useCallback(async (isRefresh = false) => {
    if (isRefresh) setIsRefreshing(true);

    // Backend returns live auctions first, then ended ones (shown with a disabled "Ended" button)
    const params = new URLSearchParams({ type: "AUCTION" });

    if (debouncedSearch) params.set("search", debouncedSearch);
    if (selectedCategory !== "all") params.set("category", selectedCategory);
    if (appliedFilters.fuelType.length > 0) params.set("fuel_type", appliedFilters.fuelType.join(","));
    if (appliedFilters.transmission.length > 0) params.set("transmission", appliedFilters.transmission.join(","));
    if (appliedFilters.bodyType.length > 0) params.set("body_type", appliedFilters.bodyType.join(","));
    if (appliedFilters.ownership.length > 0) params.set("ownership", appliedFilters.ownership.join(","));

    try {
      const res = await apiRequestDirect("GET", `http://65.2.10.30:3002/user/listings?${params.toString()}`);
      const rawText = await res.text();
      let data: any = {};
      try { data = JSON.parse(rawText); } catch { data = {}; }
      if (res.ok) {
        const items = data?.data?.data || data?.data?.listings || (Array.isArray(data?.data) ? data.data : []);
        setAuctions(items);
      }
    } catch { /* ignore */ }
    finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [appliedFilters, debouncedSearch, selectedCategory]);

  useEffect(() => { fetchAuctions(); }, [fetchAuctions]);

  useEffect(() => { fetchCategories(); }, [fetchCategories]);

  // Auto-refresh every 30 seconds
  useEffect(() => {
    const interval = setInterval(() => fetchAuctions(), 30000);
    return () => clearInterval(interval);
  }, [fetchAuctions]);

  const handleRefresh = useCallback(() => { fetchAuctions(true); }, [fetchAuctions]);

  // Apply local bid overrides
  const displayAuctions = auctions.map(a => ({
    ...a,
    lst_current_bid: localBids[a.lst_id] ?? a.lst_current_bid,
  }));
  const liveCount = displayAuctions.filter(a => !isAuctionEnded(a)).length;

  const keyExtractor = useCallback((item: any) => item.lst_id, []);
  const renderItem = useCallback(({ item }: { item: any }) => <AuctionCard item={item} onBidNow={() => handleBidNowPress(item)} onAuctionExpire={handleAuctionExpire} />, [handleBidNowPress, handleAuctionExpire]);

  return (
    <View style={[styles.container, { paddingTop: topPad }]}>
      <View style={styles.header}>
        <View>
          <Text style={styles.pageTitle}>Live Auctions</Text>
          <Text style={styles.pageSub}>{liveCount} auction{liveCount !== 1 ? "s" : ""} live now</Text>
        </View>
        <View style={styles.headerRight}>
          <Pressable onPress={showSlotDetails} style={[styles.slotChip, mySub && getSlots(mySub).available === 0 && styles.slotChipFull]}>
            <Ionicons name="layers-outline" size={13} color={mySub && getSlots(mySub).available === 0 ? Colors.danger : Colors.primary} />
            <Text style={[styles.slotChipText, mySub && getSlots(mySub).available === 0 && { color: Colors.danger }]}>
              {mySub ? `${getSlots(mySub).available}/${getSlots(mySub).total} slots free` : "Subscribe"}
            </Text>
          </Pressable>
          <View style={styles.liveIndicator}><View style={styles.livePulse} /><Text style={styles.liveText}>LIVE</Text></View>
        </View>
      </View>

      <ListingSearchFilters
        title="Live Bidding Floor"
        subtitle="Compete in real-time for the best inventory."
        searchPlaceholder="Search make, model..."
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        categories={categories}
        selectedCategory={selectedCategory}
        onCategorySelect={setSelectedCategory}
        appliedFilters={appliedFilters}
        onApplyFilters={setAppliedFilters}
      />

      {isLoading ? <View style={styles.loadWrap}><ActivityIndicator size="large" color={Colors.primary} /></View> : (
        <FlatList data={displayAuctions} renderItem={renderItem} keyExtractor={keyExtractor}
          contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} tintColor={Colors.primary} />}
          ListEmptyComponent={<View style={styles.empty}><Ionicons name="flash-outline" size={48} color={Colors.textMuted} /><Text style={styles.emptyTitle}>No Live Auctions</Text><Text style={styles.emptySub}>Check back soon</Text></View>}
        />
      )}
      <BidSheet auction={selectedAuction} visible={bidVisible} onClose={() => setBidVisible(false)} onBidSuccess={(bid) => { if (selectedAuction) setLocalBids(p => ({ ...p, [selectedAuction.lst_id]: bid })); loadMySub(); }} />
      <SubscriptionModal
        visible={subVisible}
        onClose={() => setSubVisible(false)}
        onSuccess={() => { setSubVisible(false); loadMySub(); if (selectedAuction) setBidVisible(true); }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 16 },
  pageTitle: { fontSize: 24, fontFamily: "Urbanist_700Bold", color: Colors.text },
  pageSub: { fontSize: 13, fontFamily: "Urbanist_400Regular", color: Colors.textSecondary, marginTop: 2 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  slotChip: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: Colors.card, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: Colors.cardBorder },
  slotChipFull: { backgroundColor: "#FEF2F2", borderColor: "#FECACA" },
  slotChipText: { fontSize: 11, fontFamily: "Urbanist_700Bold", color: Colors.primary },
  liveIndicator: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#FEF2F2", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: "#FECACA" },
  livePulse: { width: 7, height: 7, borderRadius: 4, backgroundColor: Colors.danger },
  liveText: { fontSize: 11, fontFamily: "Urbanist_700Bold", color: Colors.danger, letterSpacing: 0.5 },
  loadWrap: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 100, gap: 16 },
  card: { backgroundColor: Colors.card, borderRadius: 20, overflow: "hidden", borderWidth: 1, borderColor: Colors.cardBorder, shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2 },
  imgWrap: { aspectRatio: 16 / 9, position: "relative" },
  imgGrad: { ...StyleSheet.absoluteFillObject, top: "40%" },
  liveBadge: { position: "absolute", top: 12, left: 12, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#FEF2F2", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1, borderColor: "#FECACA" },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: Colors.danger },
  liveBadgeText: { fontSize: 10, fontFamily: "Urbanist_700Bold", color: Colors.danger, letterSpacing: 0.5 },
  timerWrap: { position: "absolute", bottom: 12, right: 12 },
  cardBody: { padding: 16, gap: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  cardTitle: { flex: 1, fontSize: 16, fontFamily: "Urbanist_700Bold", color: Colors.text, marginRight: 8 },
  catTag: { backgroundColor: Colors.primaryLight, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  catTagText: { fontSize: 11, fontFamily: "Urbanist_600SemiBold", color: Colors.primary },
  metaRow: { flexDirection: "row", gap: 16 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontSize: 12, fontFamily: "Urbanist_400Regular", color: Colors.textMuted },
  bottomRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  bidLabel: { fontSize: 11, fontFamily: "Urbanist_400Regular", color: Colors.textMuted },
  bidValue: { fontSize: 18, fontFamily: "Urbanist_700Bold", color: Colors.primary },
  bidNowBtn: { borderRadius: 10, overflow: "hidden" },
  bidNowGrad: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 14, paddingVertical: 10 },
  bidNowText: { fontSize: 13, fontFamily: "Urbanist_700Bold", color: "#fff" },
  empty: { alignItems: "center", justifyContent: "center", paddingTop: 80, gap: 12 },
  emptyTitle: { fontSize: 20, fontFamily: "Urbanist_700Bold", color: Colors.text },
  emptySub: { fontSize: 14, fontFamily: "Urbanist_400Regular", color: Colors.textSecondary },
});

const bidS = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  sheet: { backgroundColor: Colors.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, gap: 16, borderWidth: 1, borderColor: Colors.cardBorder },
  grabber: { width: 36, height: 4, backgroundColor: Colors.cardBorder, borderRadius: 2, alignSelf: "center", marginBottom: 8 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: 20, fontFamily: "Urbanist_700Bold", color: Colors.text },
  closeBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center", backgroundColor: Colors.surface, borderRadius: 10 },
  auctionInfo: { backgroundColor: Colors.surface, borderRadius: 14, padding: 14, gap: 10 },
  auctionTitle: { fontSize: 16, fontFamily: "Urbanist_600SemiBold", color: Colors.text },
  bidRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  bidLabel: { fontSize: 11, fontFamily: "Urbanist_400Regular", color: Colors.textMuted, marginBottom: 2 },
  bidValue: { fontSize: 22, fontFamily: "Urbanist_700Bold", color: Colors.primary },
  minInfo: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#EFF6FF", borderRadius: 10, padding: 10 },
  minText: { fontSize: 13, fontFamily: "Urbanist_500Medium", color: Colors.textSecondary },
  quickRow: { flexDirection: "row", gap: 10 },
  quickBtn: { flex: 1, backgroundColor: Colors.primaryLight, borderRadius: 10, borderWidth: 1, borderColor: Colors.primary + "33", alignItems: "center", paddingVertical: 10 },
  quickText: { fontSize: 12, fontFamily: "Urbanist_700Bold", color: Colors.primary },
  inputWrap: { flexDirection: "row", alignItems: "center", backgroundColor: Colors.inputBg, borderWidth: 1.5, borderColor: Colors.primary, borderRadius: 14, paddingHorizontal: 16, height: 54 },
  rupee: { fontSize: 18, fontFamily: "Urbanist_700Bold", color: Colors.textSecondary, marginRight: 6 },
  input: { flex: 1, fontSize: 22, fontFamily: "Urbanist_700Bold", color: Colors.text },
  bidBtn: { borderRadius: 14, overflow: "hidden" },
  bidBtnGrad: { height: 54, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  bidBtnText: { fontSize: 16, fontFamily: "Urbanist_700Bold", color: "#fff" },
});
