import SwiftUI

struct Featured: View {
    let parks: [Park]
    @ViewState private var selection: Park.ID?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Namespace private var namespace

    var body: some View {
        VStack(spacing: 5) {
            ScrollView(.horizontal) {
                LazyHStack(spacing: 0) {
                    ForEach(parks) { park in
                        NavigationLink {
                            #if os(iOS)
                            if reduceMotion {
                                ParkDetail(park: park)
                            } else {
                                ParkDetail(park: park)
                                    .navigationTransition(.zoom(sourceID: park.id, in: namespace))
                            }
                            #else
                            ParkDetail(park: park)
                            #endif
                        } label: {
                            ParkPhoto(park: park)
                                .overlay {
                                    LinearGradient(colors: [.clear, .black.opacity(0.76)],
                                                   startPoint: .center, endPoint: .bottom)
                                }
                                .overlay(alignment: .bottomLeading) {
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(park.name).font(.title.bold())
                                        Text(park.state).font(.subheadline)
                                    }
                                    .foregroundStyle(.white)
                                    .padding(.trailing, 52)
                                    .padding(18)
                                }
                                .matchedTransitionSource(id: park.id, in: namespace)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("\(park.name), \(park.state)")
                        .overlay(alignment: .bottomTrailing) {
                            Bookmark(park: park)
                                .foregroundStyle(.white)
                                .background(.black.opacity(0.38), in: Circle())
                                .padding(15)
                        }
                        .containerRelativeFrame(.horizontal)
                    }
                }.scrollTargetLayout()
            }
            .scrollIndicators(.hidden)
            .scrollTargetBehavior(.paging)
            .scrollPosition(id: $selection)
            .frame(height: 226)
            .clipShape(.rect(cornerRadius: 25))

            HStack(spacing: 0) {
                ForEach(parks) { park in
                    let active = (selection ?? parks.first?.id) == park.id
                    Button {
                        withAnimation(reduceMotion ? nil : .snappy) { selection = park.id }
                    } label: {
                        Circle().fill(active ? Color.primary : Color.secondary.opacity(0.3))
                            .frame(width: 7, height: 7)
                            .frame(width: 20, height: 22)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Show \(park.name)")
                    .accessibilityAddTraits(active ? .isSelected : [])
                }
            }
        }
    }
}

struct Bookmark: View {
    let park: Park
    @AppStorage("savedIDs") private var savedIDs = ""
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let saved = Set(savedIDs.split(separator: ",").map(String.init))
        let selected = saved.contains(park.id)
        Button {
            withAnimation(reduceMotion ? nil : .snappy) {
                savedIDs = saved.symmetricDifference([park.id]).sorted().joined(separator: ",")
            }
        } label: {
            Image(systemName: selected ? "bookmark.fill" : "bookmark")
                .font(.title3)
                .symbolEffect(.bounce, value: selected)
                .symbolEffectsRemoved(reduceMotion)
                .frame(width: 44, height: 44)
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(selected ? "Remove \(park.name) from Saved" : "Save \(park.name)")
    }
}
