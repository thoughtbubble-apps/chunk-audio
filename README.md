Chunk Audio
===========

Chunk Audio is a web-based application that leverages ffmpeg.wasm to split audio files into 10-minute chunks, and package these chunks into a downloadable ZIP file.

# Usage

[Use Chunk Audio](https://chunkaudio.briansunter.com/)

Setup
-----

**Pre-requisites**

Install Node.js 22.18 or later and Bun.

**Installation**

1. Clone the repository:

    ```
    git clone https://github.com/thoughtbubble-apps/chunk-audio.git
    ```

2. Navigate to the project directory:

    ```
    cd chunk-audio
    ```

3. Install the dependencies:

    ```
    bun install --frozen-lockfile
    ```

4. Start the application:

    ```
    bun run dev
    ```
    
Deployment
----------

Run `bun run deploy:cloudflare` to build and publish the static site on Cloudflare Workers. The build copies the pinned FFmpeg core into the site, and `public/_headers` supplies the isolation headers used by FFmpeg.

Note
----

Due to the use of ffmpeg in the browser, this application can be resource-intensive, especially for large audio files.

Contributions
-------------

We welcome contributions! Fork the repository and submit a pull request to contribute. If you encounter any issues, or have feature requests or suggestions, please open an issue in the GitHub repository.

License
-------

This project is licensed under the MIT License.
