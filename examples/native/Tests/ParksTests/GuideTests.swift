import Testing
@testable import Parks

@Test @MainActor
func sharedParkAssets() throws {
    let parks = try Guide.parks.get()
    #expect(parks.count == 8)
    #expect(Set(parks.map(\.id)).count == parks.count)
    #expect(parks.prefix(3).map(\.id) == ["yosemite", "zion", "grand-teton"])
    for park in parks {
        #expect(park.places.count == 3)
        #expect(Guide.image(for: park.id) != nil)
        #expect(Guide.credits.contains("## " + park.name))
        #expect(Guide.sources.contains("[" + park.name + "]"))
        for (index, place) in park.places.enumerated() {
            #expect(Guide.image(for: "\(park.id)-\(index)") != nil)
            #expect(Guide.credits.contains("## " + place.name))
        }
    }
}

@Test
func searchIncludesPlacesAndStates() throws {
    let parks = try Guide.parks.get()
    #expect(parks.filter { $0.matches("  TUNNEL view ") }.map(\.id) == ["yosemite"])
    #expect(parks.filter { $0.matches("Utah") }.map(\.id) == ["zion", "bryce-canyon"])
    #expect(parks.allSatisfy { $0.matches("") })
}

@Test
func sortedTiesUseParkName() throws {
    let parks = try Guide.parks.get()
    let saved = ParkSort.savedFirst.ordered(parks, saved: ["zion", "glacier"])
    #expect(saved.prefix(3).map(\.id) == ["glacier", "zion", "acadia"])
    let states = ParkSort.state.ordered(parks, saved: [])
    #expect(states.prefix(2).map(\.id) == ["joshua-tree", "yosemite"])
}
