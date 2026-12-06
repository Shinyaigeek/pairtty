# The install paths refuse musl, and the Linux binary is run on an old glibc

The Linux binary is the Bun runtime built against glibc. On Alpine, `install.sh` downloaded it and npm installed it, and running it printed only `not found`, which is what the kernel says when the program's loader is missing. Nothing said the cause. `install.sh` now stops before the download when `ldd --version` names musl. The Linux platform packages carry `libc: ["glibc"]`, so npm leaves them out on musl, and the launcher says there is no musl build when Node reports no glibc version. All three point to the build from source. The release build also runs each Linux binary in an `amazonlinux:2` container, glibc 2.26, so a Bun release that raises the glibc floor fails the build and not a user's install. By hand the binary ran down to glibc 2.17 on CentOS 7, which the README now states.

## Considered options

- Ship musl builds. Bun has musl targets, but each one is two more binaries of about 112 MB, two more npm packages and a second asset name for `pairtty update` to choose. That waits for someone who needs it.
- Test on CentOS 7 for the real floor. Its image is past end of life and may leave the registry, and a CI step that breaks for that reason teaches nothing about pairtty.
