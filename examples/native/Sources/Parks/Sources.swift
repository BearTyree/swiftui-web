import SwiftUI

struct Sources: View {
    let title: String
    let markdown: String

    // The two shared documents use headings, paragraphs and two-column reference rows.
    private var lines: [String] {
        markdown.components(separatedBy: .newlines)
            .filter { !$0.isEmpty && !$0.hasPrefix("# ") && !$0.hasPrefix("| ---") && !$0.hasPrefix("| Park |") }
            .map { line in
                line.trimmingCharacters(in: CharacterSet(charactersIn: "| "))
                    .replacingOccurrences(of: " | ", with: " · ")
                    .replacingOccurrences(of: "[PHOTOS.md](PHOTOS.md)", with: "Photo credits in Settings")
            }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if markdown.isEmpty {
                    Text("This document is missing from the park data.")
                }
                ForEach(lines, id: \.self) { line in
                    if line.hasPrefix("## ") {
                        Text(line.dropFirst(3)).font(.headline)
                    } else {
                        Text((try? AttributedString(markdown: line)) ?? AttributedString(line))
                    }
                }
            }.padding()
        }
        .navigationTitle(title)
    }
}
