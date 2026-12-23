# syntax=docker/dockerfile:1.7
#
# Build context is the repository root, so the build can read proto/:
#   docker build -f apps/checkd/Dockerfile -t whiparc/checkd .
# The tests run as part of the build: an engine that fails them has no image.

# The toolchain, also used by proto/gen.sh to run protoc.
FROM debian:bookworm-slim AS deps
# dpkg syncs every file by default, which takes many minutes on Docker Desktop.
# A build layer is thrown away if it fails, so there is nothing to protect.
RUN echo force-unsafe-io > /etc/dpkg/dpkg.cfg.d/unsafe-io
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential cmake ninja-build pkg-config \
    libgrpc++-dev protobuf-compiler protobuf-compiler-grpc libprotobuf-dev \
    nlohmann-json3-dev libgtest-dev

FROM deps AS build
WORKDIR /src
COPY proto ./proto
COPY apps/checkd ./apps/checkd
RUN cmake -S apps/checkd -B /build -G Ninja -DCMAKE_BUILD_TYPE=Release \
    && cmake --build /build \
    && ctest --test-dir /build --output-on-failure

FROM debian:bookworm-slim
RUN echo force-unsafe-io > /etc/dpkg/dpkg.cfg.d/unsafe-io
RUN apt-get update && apt-get install -y --no-install-recommends libgrpc++1.51 libprotobuf32 \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10002 --user-group --no-create-home checkd
COPY --from=build /build/checkd /usr/local/bin/checkd
USER checkd
EXPOSE 50051
HEALTHCHECK --interval=10s --timeout=3s --start-period=3s CMD ["checkd", "health"]
ENTRYPOINT ["checkd"]
CMD ["serve"]
