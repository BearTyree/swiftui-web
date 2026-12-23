import SwiftUI

struct Park: Decodable, Hashable, Identifiable {
    struct Place: Decodable, Hashable {
        let name, description: String
    }
    let id, name, state, description: String
    let places: [Place]

    func matches(_ query: String) -> Bool {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return term.isEmpty || name.localizedCaseInsensitiveContains(term)
            || state.localizedCaseInsensitiveContains(term)
            || places.contains { $0.name.localizedCaseInsensitiveContains(term) }
    }
}

enum ParkSort: String, CaseIterable {
    case name = "Park Name", state = "State", savedFirst = "Saved First"

    func ordered(_ parks: [Park], saved: Set<String>) -> [Park] {
        parks.sorted { lhs, rhs in
            switch self {
            case .state where lhs.state != rhs.state:
                return lhs.state < rhs.state
            case .savedFirst where saved.contains(lhs.id) != saved.contains(rhs.id):
                return saved.contains(lhs.id)
            default:
                return lhs.name < rhs.name
            }
        }
    }
}

enum Guide {
    // The executable uses the web example's files in place. A device app uses its bundle.
    static let directory: URL = {
        if let json = Bundle.main.url(forResource: "parks", withExtension: "json", subdirectory: "parks")
            ?? Bundle.main.url(forResource: "parks", withExtension: "json") {
            return json.deletingLastPathComponent()
        }
        let source = URL(fileURLWithPath: #filePath)
        let examples = (0..<4).reduce(source) { url, _ in url.deletingLastPathComponent() }
        return examples.appending(path: "parks")
    }()

    static let parks = Result {
        let data = try Data(contentsOf: directory.appending(path: "parks.json"))
        return try JSONDecoder().decode([Park].self, from: data)
    }

    static let credits = (try? String(contentsOf: directory.appending(path: "PHOTOS.md"), encoding: .utf8)) ?? ""

    static let sources = (try? String(contentsOf: directory.appending(path: "SOURCES.md"), encoding: .utf8)) ?? ""

    @MainActor static func image(for id: String) -> Image? {
        let url = directory.appending(path: "photos/\(id).jpg")
        #if os(macOS)
        return NSImage(contentsOf: url).map(Image.init(nsImage:))
        #else
        return UIImage(contentsOfFile: url.path).map(Image.init(uiImage:))
        #endif
    }
}

struct ParkPhoto: View {
    let park: Park
    var place: Park.Place?
    private var image: Image? {
        let id = place.flatMap { park.places.firstIndex(of: $0) }
            .map { "\(park.id)-\($0)" } ?? park.id
        if let cached = Self.images[id] { return cached }
        let loaded = Guide.image(for: id)
        Self.images[id] = loaded
        return loaded
    }
    var body: some View {
        Rectangle().fill(.quaternary).overlay {
            if let image {
                image.resizable().scaledToFill()
            } else {
                Image(systemName: "mountain.2")
            }
        }
        .clipped()
        .accessibilityHidden(true)
    }

    private static var images = [String: Image]()
}
