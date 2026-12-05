FROM rust:1.100.1-slim-trixie AS build

WORKDIR /app

COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs \
    && cargo build --release --locked \
    && rm -rf src

COPY src ./src
RUN touch src/main.rs && cargo build --release --locked

FROM gcr.io/distroless/cc-debian13:nonroot AS production

LABEL org.opencontainers.image.source=https://github.com/yhagus/routerlm-oss

COPY --from=build /app/target/release/chat-engine /usr/local/bin/chat-engine

ENV PORT=3100
EXPOSE 3100

ENTRYPOINT ["/usr/local/bin/chat-engine"]
