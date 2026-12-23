import SwiftUI

struct ParkDetail: View {
    let park: Park
    var place: Park.Place?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ScrollView {
            ParkPhoto(park: park, place: place).frame(height: place == nil ? 285 : 350)
            VStack(alignment: .leading, spacing: 16) {
                Text(place?.name ?? park.name).font(.largeTitle.bold())
                if place != nil {
                    Text("\(park.name) National Park").foregroundStyle(.secondary)
                } else {
                    Label(park.state, systemImage: "mappin.and.ellipse").foregroundStyle(.secondary)
                }
                Text(place?.description ?? park.description).lineSpacing(4)
                if place != nil {
                    Button("More in \(park.name)", systemImage: "mountain.2") { dismiss() }
                        .buttonStyle(.borderless)
                        .frame(minHeight: 44)
                } else {
                    Text("Places to see").font(.title2.bold()).padding(.top, 12)
                    ForEach(park.places, id: \.name) { landmark in
                        Divider()
                        NavigationLink {
                            ParkDetail(park: park, place: landmark)
                        } label: {
                            HStack {
                                ParkPhoto(park: park, place: landmark)
                                    .frame(width: 43, height: 43)
                                    .clipShape(.rect(cornerRadius: 10, style: .continuous))
                                Text(landmark.name).font(.headline)
                                Spacer()
                                Image(systemName: "chevron.right").foregroundStyle(.tertiary)
                            }
                            .frame(minHeight: 44)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(20)
        }
        .toolbar { Bookmark(park: park) }
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
    }
}
