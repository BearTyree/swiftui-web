import SwiftUI

@main
struct ParksApp: App {
    var body: some Scene {
        WindowGroup("Parks") {
            switch Guide.parks {
            case .success(let parks):
                GuideTabs(parks: parks)
            case .failure(let error):
                ContentUnavailableView("Unable to load parks", systemImage: "photo",
                    description: Text(error.localizedDescription))
            }
        }
        #if os(macOS)
        .defaultSize(width: 430, height: 850)
        #endif
    }
}

struct GuideTabs: View {
    let parks: [Park]
    @Environment(\.colorScheme) private var scheme
    @ViewState private var query = ""

    var body: some View {
        TabView {
            Tab("Explore", systemImage: "binoculars") {
                Catalog(title: "Explore", parks: parks, featured: true)
            }
            Tab("Saved", systemImage: "bookmark") {
                Catalog(title: "Saved", parks: parks, savedOnly: true)
            }
            Tab(role: .search) {
                Catalog(title: "Search", parks: parks, query: query)
                    .searchable(text: $query, prompt: "Parks, states and places")
            }
        }
        .tint(scheme == .dark
              ? Color(red: 0.51, green: 0.81, blue: 0.65)
              : Color(red: 0.1, green: 0.35, blue: 0.24))
        #if os(macOS)
        .frame(minWidth: 370, minHeight: 530)
        #endif
    }
}

struct Catalog: View {
    let title: String
    let parks: [Park]
    var featured = false
    var savedOnly = false
    var query = ""
    @AppStorage("savedIDs") private var savedIDs = ""
    @AppStorage("compactRows") private var compact = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ViewState private var showSettings = false
    @AppStorage("sortOrder") private var order: ParkSort = .name

    private var filtered: [Park] {
        let ids = Set(savedIDs.split(separator: ",").map(String.init))
        let matches = parks.filter { park in
            (!savedOnly || ids.contains(park.id)) && park.matches(query)
        }
        return (featured ? order : .name).ordered(matches, saved: ids)
    }

    var body: some View {
        let results = filtered
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    #if os(macOS)
                    Text(title).font(.largeTitle.bold())
                    #endif
                    if featured {
                        Featured(parks: parks.filter { ["yosemite", "zion", "grand-teton"].contains($0.id) })
                        HStack {
                            Text("All Parks").font(.title2.bold())
                            Spacer()
                            Menu("Sort parks", systemImage: "arrow.up.arrow.down") {
                                Picker("Sort parks", selection: $order.animation(reduceMotion ? nil : .snappy)) {
                                    ForEach(ParkSort.allCases, id: \.self) { mode in
                                        Text(mode.rawValue).tag(mode)
                                    }
                                }
                            }
                            .labelStyle(.iconOnly)
                            .menuIndicator(.hidden)
                            .frame(minWidth: 44, minHeight: 44)
                        }
                    }
                    if results.isEmpty {
                        if savedOnly {
                            ContentUnavailableView("No saved parks", systemImage: "bookmark",
                                description: Text("Tap a bookmark to keep a park here."))
                        } else {
                            ContentUnavailableView.search(text: query)
                        }
                    }
                    ForEach(results) { park in
                        NavigationLink {
                            ParkDetail(park: park)
                        } label: {
                            HStack(spacing: 13) {
                                ParkPhoto(park: park)
                                    .frame(width: compact ? 44 : 66, height: compact ? 44 : 66)
                                    .clipShape(.rect(cornerRadius: compact ? 10 : 15))
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(park.name).font(.headline)
                                    Text(park.state).foregroundStyle(.secondary).font(.subheadline)
                                }
                                Spacer()
                                Image(systemName: "chevron.right").font(.footnote.bold()).foregroundStyle(.tertiary)
                            }.contentShape(Rectangle())
                        }.buttonStyle(.plain)
                        if park.id != results.last?.id { Divider().padding(.leading, compact ? 57 : 79) }
                    }
                }
                .padding(20)
                .animation(reduceMotion ? nil : .snappy, value: compact)
            }
            .navigationTitle(title)
            .toolbar {
                if featured {
                    Button("Settings", systemImage: "slider.horizontal.3") { showSettings = true }
                }
            }
            .sheet(isPresented: $showSettings) {
                NavigationStack {
                    Form {
                        Toggle("Compact rows", isOn: $compact)
                        NavigationLink("Photo credits") {
                            Sources(title: "Photo credits", markdown: Guide.credits)
                        }
                        NavigationLink("Park sources") {
                            Sources(title: "Park sources", markdown: Guide.sources)
                        }
                    }
                    .formStyle(.grouped)
                    .navigationTitle("Settings")
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Done") { showSettings = false }
                        }
                    }
                }
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
                #if os(macOS)
                .frame(width: 390, height: 390)
                #endif
            }
        }
    }
}

// Select the SwiftUI property wrapper on command-line toolchains that omit the State macro plugin.
typealias ViewState<Value> = SwiftUI.State<Value>
