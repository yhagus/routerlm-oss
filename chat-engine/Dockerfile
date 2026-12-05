# Image for the experimental Rust chat engine (ADR 0114),
# published as ghcr.io/yhagus/routerlm-chat-engine. Build context: chat-engine/.

# The tag pins the same toolchain as rust-toolchain.toml, which is left out
# of the image so rustup does not download its extra components.
FROM rust:1.100.1-slim-trixie AS build

WORKDIR /app

# Build the dependencies alone first, so a source change reuses that layer.
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs \
    && cargo build --release --locked \
    && rm -rf src

COPY src ./src
RUN touch src/main.rs && cargo build --release --locked

# glibc and libgcc only: the engine links nothing else.
FROM gcr.io/distroless/cc-debian13:nonroot AS production

# Links the GHCR package to the repository.
LABEL org.opencontainers.image.source=https://github.com/yhagus/routerlm-oss

COPY --from=build /app/target/release/chat-engine /usr/local/bin/chat-engine

ENV PORT=3100
EXPOSE 3100

ENTRYPOINT ["/usr/local/bin/chat-engine"]
