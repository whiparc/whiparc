cmake_minimum_required(VERSION 3.25)
project(checkd LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
add_compile_options(-Wall -Wextra -Wpedantic)

# The shared contract lives at the repository root, outside this folder.
set(CHECKS_PROTO_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../proto" CACHE PATH "Root of the shared .proto files")

find_package(nlohmann_json REQUIRED)
find_package(Threads REQUIRED)
find_package(PkgConfig REQUIRED)
pkg_check_modules(GRPC REQUIRED IMPORTED_TARGET grpc++ protobuf)
find_program(PROTOC protoc REQUIRED)
find_program(GRPC_CPP_PLUGIN grpc_cpp_plugin REQUIRED)

set(GENERATED "${CMAKE_CURRENT_BINARY_DIR}/generated")
file(MAKE_DIRECTORY "${GENERATED}")

function(generate_grpc out_var proto_root proto_file)
  get_filename_component(name "${proto_file}" NAME_WE)
  get_filename_component(dir "${proto_file}" DIRECTORY)
  set(base "${GENERATED}/${dir}/${name}")
  set(outputs "${base}.pb.cc" "${base}.pb.h" "${base}.grpc.pb.cc" "${base}.grpc.pb.h")
  add_custom_command(
    OUTPUT ${outputs}
    COMMAND ${PROTOC} -I "${proto_root}" --cpp_out "${GENERATED}" --grpc_out "${GENERATED}"
            --plugin=protoc-gen-grpc=${GRPC_CPP_PLUGIN} "${proto_root}/${proto_file}"
    DEPENDS "${proto_root}/${proto_file}"
    VERBATIM)
  set(${out_var} ${outputs} PARENT_SCOPE)
endfunction()

generate_grpc(CHECKS_SOURCES "${CHECKS_PROTO_ROOT}" "checks/v1/checks.proto")
generate_grpc(HEALTH_SOURCES "${CMAKE_CURRENT_SOURCE_DIR}/proto" "health.proto")

# The engine itself has no gRPC in it, so tests link only this.
add_library(engine STATIC src/engine.cpp)
target_include_directories(engine PUBLIC src)
target_link_libraries(engine PUBLIC nlohmann_json::nlohmann_json)

add_executable(checkd src/main.cpp ${CHECKS_SOURCES} ${HEALTH_SOURCES})
target_include_directories(checkd PRIVATE "${GENERATED}" "${GENERATED}/checks/v1")
target_link_libraries(checkd PRIVATE engine PkgConfig::GRPC Threads::Threads)

option(CHECKD_TESTS "Build the GoogleTest suite" ON)
if(CHECKD_TESTS)
  enable_testing()
  find_package(GTest REQUIRED)
  add_executable(engine_test tests/engine_test.cpp)
  target_link_libraries(engine_test PRIVATE engine GTest::gtest_main)
  include(GoogleTest)
  gtest_discover_tests(engine_test)
endif()

install(TARGETS checkd RUNTIME DESTINATION bin)
